import { deleteIfCurrent } from "./bounded-cache";
import type { Host } from "./host";
import { waitForPlayer } from "./playback";
import { within } from "./remote-lyrics";
import { spotifySongKey, spotifySongUri } from "./spotify-song";
import { analyzeWrappedClip } from "./wrapped-alignment";
import type { WrappedSong } from "./wrapped-data";
import { wrappedTrackDuration } from "./wrapped-lyrics";

const cueWaitMs = 1600;
const lyricCueWaitMs = 450;
const loopLeadMs = 200;
const pendingCloses = new WeakMap<Host, Promise<void>>();

export type WrappedCue = { trackId: string; positionMs: number; requestedAt: number };
const playbackCues = new WeakMap<Host, WrappedCue>();
const cueListeners = new Set<() => void>();

export function subscribeWrappedCue(listener: () => void) {
  cueListeners.add(listener);
  return () => { cueListeners.delete(listener); };
}

export function currentWrappedCue(host: Host, trackId: string) {
  const cue = playbackCues.get(host);
  return cue?.trackId === trackId ? cue : undefined;
}

function setWrappedCue(host: Host, cue?: WrappedCue) {
  if (cue) playbackCues.set(host, cue);
  else if (!playbackCues.delete(host)) return;
  cueListeners.forEach(listener => listener());
}

function fallbackPosition(uri: string, durationMs: number) {
  if (!(durationMs > 0)) return;
  let hash = 2166136261;
  for (let i = 0; i < uri.length; i++) hash = Math.imul(hash ^ uri.charCodeAt(i), 16777619);
  const fraction = .35 + (hash >>> 0) / 2 ** 32 * .3;
  return Math.round(durationMs * fraction);
}

type Segment = {
  id: string;
  start: number;
  position: number;
  playbackId?: string;
  lastCheck?: number;
  lastSeek: number;
};

export function createWrappedPlayback(host: Host, onPlayback: (uri?: string) => void,
  prepareLyricCue: (song: WrappedSong, duration: number) => Promise<((position: number) => number) | undefined>) {
  const lifetime = new AbortController();
  const cuePoints = new Map<string, Promise<number | undefined>>();
  let pending = pendingCloses.get(host) ?? Promise.resolve();
  let generation = 0;
  let soundtrack: string | undefined;
  let playingTrack: string | undefined;
  let segment: Segment | undefined;
  let interrupted: { id: string; segment?: Segment; soundtrack?: string } | undefined;
  let previousRepeat: ReturnType<Host["repeat"]> | undefined;
  let timer = 0;

  function prepare(song: WrappedSong) {
    const trackId = spotifySongKey(song.uri);
    if (song.startMs !== undefined || !song.preview || !trackId || lifetime.signal.aborted) return;
    const key = `${song.uri}/${song.preview}`;
    let cue = cuePoints.get(key);
    if (!cue) {
      cue = analyzeWrappedClip(host, trackId, song.preview, lifetime.signal).catch(() => undefined);
      cuePoints.set(key, cue);
    }
    return cue;
  }

  async function startPosition(song: WrappedSong, id: string) {
    if (song.startMs !== undefined) return song.startMs;
    const cue = prepare(song);
    const duration = host.track()?.id === id && host.duration() > 0
      ? Promise.resolve(host.duration())
      : wrappedTrackDuration(id);
    const lyricCue = duration.then(length => prepareLyricCue(song, length)).catch(() => undefined);
    const aligned = await within(cue, cueWaitMs);
    const position = aligned ?? fallbackPosition(song.uri, await duration);
    if (position === undefined || lifetime.signal.aborted) return position;
    const adjust = await within(lyricCue, lyricCueWaitMs);
    return adjust?.(position) ?? position;
  }

  async function restoreRepeat() {
    const repeat = previousRepeat;
    previousRepeat = undefined;
    if (repeat !== undefined && host.repeat() === "track") await host.setRepeat(repeat);
  }

  function clearSegment() {
    segment = undefined;
    window.clearTimeout(timer);
    setWrappedCue(host);
  }

  function stop(pause = false, preserveVideoSoundtrack = false) {
    soundtrack = undefined;
    if (!preserveVideoSoundtrack) interrupted = undefined;
    const current = ++generation;
    clearSegment();
    if (!lifetime.signal.aborted) onPlayback();
    pending = pending.then(async () => {
      try {
        if (pause && current === generation && playingTrack && host.track()?.id === playingTrack && host.playing()) {
          const id = playingTrack;
          await host.toggle();
          await waitForPlayer(host, () => host.track()?.id !== id || !host.playing(), 1200);
        }
      } finally {
        playingTrack = undefined;
        await restoreRepeat();
      }
    }).catch(() => {});
  }

  function pauseForVideo() {
    const previousSegment = segment ?? interrupted?.segment;
    const previousSoundtrack = soundtrack ?? interrupted?.soundtrack;
    soundtrack = undefined;
    const current = ++generation;
    clearSegment();
    onPlayback();
    pending = pending.then(async () => {
      if (current !== generation) return;
      const id = host.track()?.id;
      if (!id || !host.playing()) return;
      const active = previousSegment?.id === id ? previousSegment : undefined;
      const captured = { id, segment: active, soundtrack: active ? previousSoundtrack : undefined };
      interrupted = captured;
      let confirmed = false;
      try {
        await host.toggle();
        confirmed = await waitForPlayer(host, () => host.track()?.id !== id || !host.playing(), 1500) && host.track()?.id === id;
      } finally {
        if (!confirmed && interrupted === captured) interrupted = undefined;
      }
    }).catch(() => {});
    return pending;
  }

  function resumeAfterVideo() {
    const current = generation;
    pending = pending.then(async () => {
      if (current !== generation) return;
      const paused = interrupted;
      if (!paused || host.track()?.id !== paused.id) {
        interrupted = undefined;
        return;
      }
      if (!host.playing()) {
        await host.toggle();
        await waitForPlayer(host, () => current !== generation || host.track()?.id !== paused.id || host.playing(), 1200);
      }
      if (current !== generation) return;
      interrupted = undefined;
      if (host.track()?.id !== paused.id || !paused.segment) return;
      soundtrack = paused.soundtrack;
      segment = paused.segment;
      segment.lastCheck = undefined;
      setWrappedCue(host, { trackId: paused.id, positionMs: host.position(), requestedAt: performance.now() });
      onPlayback(spotifySongUri(paused.id));
      checkLoop();
    }).catch(() => {});
  }

  function checkLoop() {
    window.clearTimeout(timer);
    const active = segment;
    if (!active) return;
    const id = host.track()?.id;
    if (id && id !== active.id) {
      stop();
      return;
    }
    if (id !== active.id || !host.playing()) {
      active.lastCheck = undefined;
      return;
    }

    const duration = host.duration();
    const position = host.position();
    if (!(duration > 0) || !Number.isFinite(position)) return;
    const playbackId = host.playbackId();
    const now = performance.now();
    const reachedEnd = active.lastCheck !== undefined && position + 1000 < active.position &&
      active.position + now - active.lastCheck >= duration - loopLeadMs;
    const restarted = position < active.start && (reachedEnd || active.position > duration - 2000 ||
      (!!playbackId && !!active.playbackId && playbackId !== active.playbackId));
    active.playbackId = playbackId;
    active.position = position;
    active.lastCheck = now;
    if ((restarted || position >= duration - loopLeadMs) && now - active.lastSeek >= 900) {
      active.lastSeek = now;
      // Native Repeat One protects the queue if the webview sleeps through the end.
      void Promise.resolve().then(() => {
        if (segment === active && host.track()?.id === active.id && host.playing()) {
          setWrappedCue(host, { trackId: active.id, positionMs: active.start, requestedAt: performance.now() });
          return host.seek(active.start);
        }
      }).catch(() => {});
    }
    timer = window.setTimeout(checkLoop, Math.min(5000, Math.max(80, duration - position - loopLeadMs, active.lastSeek + 900 - now)));
  }

  const unwatchControls = host.watchControls(checkLoop);
  document.addEventListener("visibilitychange", checkLoop);

  function play(uri: string, song?: WrappedSong) {
    const id = spotifySongKey(uri);
    if (!id) return;
    interrupted = undefined;
    const current = ++generation;
    clearSegment();
    onPlayback();
    const cue = song ? startPosition(song, id).catch(() => undefined) : Promise.resolve(0);
    void cue.then(start => {
      if (current !== generation) return;
      pending = pending.then(async () => {
        if (current !== generation) return;
        const onTrack = () => host.track()?.id === id;
        playingTrack = id;
        let playedAt = false;
        if (!song || !onTrack()) {
          playedAt = await host.playTrackAt(uri, start ?? 0).catch(() => false);
          if (!playedAt && current === generation) await host.playTrack(uri);
          await waitForPlayer(host, () => current !== generation || (onTrack() && host.playing()), 2500);
        }
        if (current !== generation) return;
        if (!onTrack()) throw new Error("Spotify did not start the selected track.");
        const duration = host.duration();
        let requested = start ?? fallbackPosition(uri, duration) ?? 0;
        if (start === undefined && song && duration > 0) {
          const adjust = await within(prepareLyricCue(song, duration), lyricCueWaitMs);
          if (current !== generation || !onTrack()) return;
          requested = adjust?.(requested) ?? requested;
        }
        const loopStart = duration > 0 ? Math.min(requested, Math.max(0, duration - 1000)) : requested;
        setWrappedCue(host, { trackId: id, positionMs: loopStart, requestedAt: performance.now() });
        if (!playedAt || Math.abs(host.position() - loopStart) > 1000) await host.seek(loopStart);
        if (current !== generation || !onTrack()) return;
        if (!host.playing()) {
          await host.toggle();
          await waitForPlayer(host, () => current !== generation || !onTrack() || host.playing(), 1200);
        }
        if (current !== generation || !onTrack()) return;
        segment = { id, start: loopStart, position: host.position(), playbackId: host.playbackId(), lastSeek: -Infinity };
        onPlayback(spotifySongUri(id));
        checkLoop();
        if (host.repeat() !== "track" && !host.repeatTrackBlocked() && segment?.id === id) {
          previousRepeat ??= host.repeat();
          try {
            await host.setRepeat("track");
            await waitForPlayer(host, () => host.repeat() === "track", 700);
          } catch { /* The playhead can still loop in the current client. */ }
        }
      }).catch(async () => {
        if (current !== generation) return;
        soundtrack = undefined;
        playingTrack = undefined;
        clearSegment();
        host.notifyError("Spotify couldn’t play the Wrapped track.");
        await restoreRepeat().catch(() => {});
      });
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
    prepare,
    pauseForVideo,
    resumeAfterVideo,
    stop,
    dispose() {
      lifetime.abort();
      unwatchControls();
      document.removeEventListener("visibilitychange", checkLoop);
      stop();
      const closing = pending;
      pendingCloses.set(host, closing);
      void closing.finally(() => {
        deleteIfCurrent(pendingCloses, host, closing);
      });
    },
  };
}
