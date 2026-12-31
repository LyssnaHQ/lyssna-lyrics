import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useCommittedRef } from "./component-refs";
import type { Host } from "./host";
import { watchPlaybackFrames } from "./playback-frames";
import { isLocalArtwork } from "./lyssna/local-artwork";
import { findLocalPlaybarArtwork, findPlaybarCover } from "./now-playing";
import { isSongUri } from "./spotify-song";

// A queue handoff can clear the display track for one or more updates.
// Only bridge that gap while Spotify hasn't selected a non-song item.
export const playbackGapMs = 750;
export function canBridgeTrackGap(host: Host) {
  const uri = host.playbackItemUri();
  return !uri || isSongUri(uri);
}

// Preserve an existing surface through a lookup or a short player gap.
// Store only its mode. Track-specific content must still reset immediately.
export function usePlaybackSurface<T extends boolean | string | undefined>(host: Host, { ready, waiting, betweenSongs }: {
  ready: T; waiting?: boolean; betweenSongs: boolean;
}, view: Window = window) {
  const [shown, setShown] = useState(ready);
  const gap = !ready && !!shown && betweenSongs && canBridgeTrackGap(host);
  const visible = !ready && (gap || waiting) ? shown : ready;
  if (shown !== visible) setShown(visible);
  useLayoutEffect(() => {
    if (!gap) return;
    const timer = view.setTimeout(() => setShown(ready), playbackGapMs);
    return () => view.clearTimeout(timer);
  }, [gap, ready, view]);
  return visible;
}

export function waitForPlayer(host: Host, ready: () => boolean, timeout: number): Promise<boolean> {
  if (ready()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let unwatch: (() => void) | undefined;
    let finished = false;
    const timer = window.setTimeout(() => finish(ready()), timeout);
    unwatch = host.watchControls(() => { if (ready()) finish(true); });
    function finish(result: boolean) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      unwatch?.();
      resolve(result);
    }
    if (finished) unwatch();
    else if (ready()) finish(true);
  });
}

function useLocalCover(track: ReturnType<Host["track"]>) {
  const [fallback, setFallback] = useState<{ track: NonNullable<typeof track>; url: string }>();
  useEffect(() => {
    if (!track?.local || (track.cover && !isLocalArtwork(track.cover))) return;
    let active = true;
    let observer: MutationObserver | undefined;
    let playbar: Element | null = null;
    let previousUrl: string | undefined;
    const song = track;
    function update() {
      if (!active) return;
      const url = findLocalPlaybarArtwork(song) ?? "";
      if (url === previousUrl) return;
      previousUrl = url;
      setFallback({ track: song, url });
    }
    function watchPlaybar() {
      if (!active) return;
      update();
      playbar = findPlaybarCover()?.closest(".main-nowPlayingBar-left") ??
        document.querySelector(".main-nowPlayingBar-nowPlayingBar, [data-testid='now-playing-bar']");
      if (!playbar) return;
      observer = new MutationObserver(update);
      observer.observe(playbar, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["src", "srcset"] });
      playbar.addEventListener("load", update, true);
      playbar.addEventListener("error", update, true);
    }
    if (track.cover) {
      const image = new Image();
      image.src = track.cover;
      void image.decode().catch(watchPlaybar);
    } else {
      watchPlaybar();
    }
    return () => {
      active = false;
      observer?.disconnect();
      playbar?.removeEventListener("load", update, true);
      playbar?.removeEventListener("error", update, true);
    };
  }, [track]);
  return fallback && fallback.track === track ? fallback.url : track?.cover;
}

export function usePlayback(host: Host, watchNarration = false) {
  const [track, setTrack] = useState(host.track);
  const [playing, setPlaying] = useState(host.playing);
  const [narrating, setNarrating] = useState(() => watchNarration && host.djNarrating());
  const cover = useLocalCover(track);
  useEffect(() => {
    const update = () => {
      const next = host.track();
      setTrack((old) => next?.id === old?.id && next?.cover === old?.cover &&
        next?.title === old?.title && next?.artist === old?.artist && next?.artists === old?.artists && next?.album === old?.album &&
        next?.artistUri === old?.artistUri && next?.year === old?.year &&
        next?.isrc === old?.isrc && next?.albumUri === old?.albumUri && next?.albumUpc === old?.albumUpc ? old : next);
      setPlaying(host.playing());
      if (watchNarration) setNarrating(host.djNarrating());
    };
    const unwatch = watchNarration ? host.watchControls(update) : host.watch(update);
    update();
    return unwatch;
  }, [host, watchNarration]);
  const displayTrack = useMemo(() => track && cover !== undefined && cover !== track.cover ? { ...track, cover } : track, [track, cover]);
  return { track: narrating ? null : displayTrack, playing, narrating };
}

export type PlaybackClock = {
  position: number;
  paint?: (position: number) => boolean;
  afterStart?: () => void;
};

export type PositionFrame = { current: PlaybackClock | undefined };

const exactPosition = (position: number) => position;
const advance = (revision: number) => revision + 1;

export function usePosition(host: Host, playing: boolean, view: Window = window, read = host.position, minIntervalMs = 0,
  frameConsumer: PositionFrame, select: (position: number) => number | boolean = exactPosition,
  crossesBoundary?: (from: number, to: number) => boolean) {
  // Keep the raw sample so timed lyrics start at the right position even
  // when the loading screen skipped every frame since the last seek.
  const clock: PlaybackClock = frameConsumer.current ??= { position: read() };
  const position = clock.position;
  const [, refresh] = useState(0);
  const receive = useCommittedRef((next: number, tick = false) => {
    const previous = clock.position;
    clock.position = next;
    // The host and frame clock can both advance playback. Keep the raw
    // sample for the next render even when the row paints it directly.
    if (tick && clock.paint &&
      !crossesBoundary?.(position, next) && clock.paint(next)) return;
    // A seek can arrive before React commits the last update, or undo it.
    const value = select(next);
    if (!Object.is(value, select(position)) || !Object.is(value, select(previous))) refresh(advance);
  });
  useLayoutEffect(() => { receive.current(read()); }, [read, receive]);
  useEffect(() => {
    const stop = watchPosition(host, playing, view, read, minIntervalMs, (next, tick) => receive.current(next, tick));
    // The first paint can start springs before the playback clock exists.
    // Sample song time before stepping those springs on the next frame.
    if (playing) clock.afterStart?.();
    return stop;
  }, [host, playing, view, read, minIntervalMs, receive, clock]);
  return position;
}

export function watchPosition(host: Host, playing: boolean, view: Window, read: () => number,
  interval: number, receive: (position: number, tick?: boolean) => void) {
  const update = () => receive(read(), playing);
  // Spicetify's progress event only ticks during playback. A paused seek
  // still changes the underlying player state.
  const unwatch = playing ? host.watch(update, true) : host.watchControls(update);
  receive(read());
  if (!playing) {
    if (read === host.position) return unwatch;
    const timer = view.setInterval(update, 100);
    return () => { view.clearInterval(timer); unwatch(); };
  }
  const stop = watchPlaybackFrames(view, interval, update);
  return () => { stop(); unwatch(); };
}

export function usePlaybackControls(host: Host, trackId?: string, includeDJ = false) {
  const read = () => ({
    liked: !!trackId && host.liked(),
    shuffle: host.shuffle(),
    repeat: host.repeat(),
    canJumpDJ: includeDJ && host.canJumpDJ(),
  });
  const [controls, setControls] = useState(read);
  function update() {
    const next = read();
    setControls((old) => old.liked === next.liked && old.shuffle === next.shuffle &&
      old.repeat === next.repeat && old.canJumpDJ === next.canJumpDJ ? old : next);
  }
  useEffect(() => {
    const unwatch = host.watchControls(update);
    update();
    return unwatch;
  }, [host, trackId, includeDJ]);

  function activate(operation: () => unknown) {
    return async () => {
      try { await operation(); }
      catch (error) { console.warn("[Lyssna Lyrics] Playback control failed", error); }
      finally { update(); }
    };
  }
  const cycleRepeat = () => {
    const mode = host.repeat();
    return host.setRepeat(mode === "off" ? "context" : mode === "context" ? "track" : "off");
  };
  return { ...controls, activate, cycleRepeat };
}

export function clock(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
