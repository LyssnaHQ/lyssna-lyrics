import type { Host } from "./host";
import { waitForPlayer } from "./playback";
import type { WrappedSong } from "./wrapped-data";

export function createWrappedPlayback(host: Host) {
  const audio = new Audio();
  audio.preload = "none";
  let pending = Promise.resolve();
  let generation = 0;
  let soundtrack: string | undefined;
  let interrupted: { trackId: string; playbackId?: string } | undefined;
  let unwatchVolume: (() => void) | undefined;

  function stopClip() {
    unwatchVolume?.();
    unwatchVolume = undefined;
    if (!audio.hasAttribute("src")) return;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }

  const unwatchPlayback = host.watchControls(() => {
    if (!host.playing() || !audio.hasAttribute("src")) return;
    ++generation;
    interrupted = undefined;
    stopClip();
  });

  function restorePlayback() {
    const prior = interrupted;
    interrupted = undefined;
    if (prior && prior.trackId === host.track()?.id && prior.playbackId === host.playbackId() && !host.playing()) {
      return host.toggle();
    }
  }

  function stop() {
    soundtrack = undefined;
    const current = ++generation;
    stopClip();
    pending = pending.then(async () => {
      if (current === generation) await restorePlayback();
    }).catch(() => {});
  }

  async function playClip(url: string, current: number) {
    if (host.playing()) {
      const trackId = host.track()?.id;
      interrupted = trackId ? { trackId, playbackId: host.playbackId() } : undefined;
      await host.toggle();
      if (!await waitForPlayer(host, () => !host.playing() || current !== generation, 750)) {
        throw new Error("Spotify is still playing.");
      }
    }
    if (current !== generation) return;
    unwatchVolume = host.watchVolume(volume => { audio.volume = volume; });
    audio.src = url;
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
  }

  function play(uri: string, preview?: string, manual = false) {
    const current = ++generation;
    stopClip();
    pending = pending.then(async () => {
      if (current !== generation) return;
      if (preview) {
        try {
          await playClip(preview, current);
          return;
        } catch {
          if (current !== generation) return;
          stopClip();
        }
      }
      if (!manual && host.track()?.id === uri.slice("spotify:track:".length)) {
        if (!host.playing()) await host.toggle();
      } else {
        await host.playTrack(uri);
      }
      interrupted = undefined;
    }).catch(async () => {
      if (current !== generation) return;
      host.notifyError("Spotify couldn’t play the Wrapped track.");
      try { await restorePlayback(); } catch { /* Spotify can reject playback after a device change. */ }
    });
  }

  return {
    follow(song: WrappedSong) {
      const key = song.preview ?? song.uri;
      if (key === soundtrack) return;
      soundtrack = key;
      play(song.uri, song.preview);
    },
    playTrack(uri: string) { play(uri, undefined, true); },
    stop,
    dispose() {
      unwatchPlayback();
      stop();
    },
  };
}
