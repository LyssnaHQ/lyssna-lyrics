import type { Host } from "./host";
import { waitForPlayer } from "./playback";
import { spotifySongKey } from "./spotify-song";
import { alignWrappedClip } from "./wrapped-alignment";
import type { WrappedSong } from "./wrapped-data";

export type WrappedClipPlayback = {
  song: WrappedSong;
  audio: HTMLAudioElement;
  offsetMs?: number;
  durationMs?: number;
};
export type WrappedPlaybackState = WrappedClipPlayback | { nativeUri: string };

export function createWrappedPlayback(host: Host, onPlayback: (playback?: WrappedPlaybackState) => void) {
  const audio = new Audio();
  audio.preload = "none";
  audio.loop = true;
  const clipTimings = new Map<string, { offsetMs: number; durationMs: number }>();
  let pending = Promise.resolve();
  let generation = 0;
  let soundtrack: string | undefined;
  let interrupted: { trackId: string; playbackId?: string } | undefined;
  let unwatchVolume: (() => void) | undefined;
  let clipSession: AbortController | undefined;
  let disposed = false;

  function stopClip() {
    clipSession?.abort();
    clipSession = undefined;
    unwatchVolume?.();
    unwatchVolume = undefined;
    if (!audio.hasAttribute("src")) return;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }

  const unwatchPlayback = host.watchControls(() => {
    if (!audio.hasAttribute("src") || !host.playing()) return;
    ++generation;
    interrupted = undefined;
    stopClip();
    onPlayback();
  });
  function clipEnded() {
    soundtrack = undefined;
    stopClip();
    onPlayback();
  }
  audio.addEventListener("ended", clipEnded);

  async function restorePlayback() {
    const prior = interrupted;
    interrupted = undefined;
    if (prior && prior.trackId === host.track()?.id && prior.playbackId === host.playbackId() && !host.playing()) {
      await host.toggle();
    }
  }

  function stop() {
    soundtrack = undefined;
    const current = ++generation;
    stopClip();
    if (!disposed) onPlayback();
    pending = pending.then(async () => {
      if (current === generation) await restorePlayback();
    }).catch(() => {});
  }

  async function playClip(song: WrappedSong, preview: string, current: number) {
    if (host.playing()) {
      const trackId = host.track()?.id;
      interrupted = trackId ? { trackId, playbackId: host.playbackId() } : undefined;
      await host.toggle();
      if (!await waitForPlayer(host, () => !host.playing() || current !== generation, 750)) {
        throw new Error("Spotify is still playing.");
      }
    }
    if (current !== generation) return;
    const key = `${song.uri}/${preview}`;
    const knownTiming = clipTimings.get(key);
    const clip = { audio, song, durationMs: knownTiming?.durationMs, offsetMs: song.startMs ?? knownTiming?.offsetMs };
    onPlayback(clip);
    unwatchVolume = host.watchVolume(volume => { audio.volume = volume; });
    audio.src = preview;
    let timer: number | undefined;
    try {
      await Promise.race([
        audio.play(),
        new Promise<never>((_, reject) => {
          timer = window.setTimeout(() => reject(new Error("Wrapped clip timed out.")), 3000);
        }),
      ]);
    } finally {
      window.clearTimeout(timer);
    }
    if (current !== generation) return;
    const controller = new AbortController();
    clipSession = controller;
    audio.addEventListener("error", () => {
      if (current === generation) play(song.uri, { ...song, preview: undefined });
    }, { once: true, signal: controller.signal });
    const trackId = spotifySongKey(song.uri);
    if (clip.offsetMs !== undefined || !trackId) return;
    void alignWrappedClip(host, trackId, preview, controller.signal).then(timing => {
      if (!timing || current !== generation || controller.signal.aborted) return;
      clipTimings.set(key, timing);
      onPlayback({ ...clip, ...timing });
    }).catch(() => {});
  }

  async function playNative(uri: string, current: number, startMs?: number, manual = false) {
    const isCurrentTrack = () => host.track()?.id === spotifySongKey(uri);
    if (!manual && isCurrentTrack()) {
      if (startMs !== undefined) await host.seek(startMs);
      if (current === generation && !host.playing()) await host.toggle();
      return;
    }
    if (startMs !== undefined && await host.playTrackAt(uri, startMs)) return;
    if (current !== generation) return;
    await host.playTrack(uri);
    if (startMs !== undefined &&
        await waitForPlayer(host, () => current !== generation || isCurrentTrack(), 2500) &&
        current === generation && isCurrentTrack()) {
      await host.seek(startMs);
    }
  }

  function play(uri: string, song?: WrappedSong) {
    const current = ++generation;
    stopClip();
    onPlayback();
    pending = pending.then(async () => {
      if (current !== generation) return;
      if (song?.preview) {
        try {
          await playClip(song, song.preview, current);
          return;
        } catch {
          if (current !== generation) return;
          stopClip();
          onPlayback();
        }
      }
      await playNative(uri, current, song?.startMs, !song);
      interrupted = undefined;
      if (current === generation) onPlayback({ nativeUri: uri });
    }).catch(async () => {
      if (current !== generation) return;
      host.notifyError("Spotify couldn’t play the Wrapped track.");
      try { await restorePlayback(); } catch { /* Spotify can reject playback after a device change. */ }
    });
  }

  return {
    follow(song: WrappedSong) {
      const key = `${song.uri}/${song.preview ?? ""}/${song.startMs ?? ""}`;
      if (key === soundtrack) return;
      soundtrack = key;
      play(song.uri, song);
    },
    playTrack(uri: string) { play(uri); },
    stop,
    dispose() {
      disposed = true;
      unwatchPlayback();
      audio.removeEventListener("ended", clipEnded);
      stop();
    },
  };
}
