import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createChangeListeners, noSnapshot, noSubscription } from "./change-listeners";
import { useCommittedRef } from "./component-refs";
import type { Host, Track } from "./host";
import { watchPlaybackFrames } from "./playback-frames";
import { playbackState } from "./playback-state";
import { isLocalArtwork } from "./lyssna/local-artwork";
import { findLocalPlaybarArtwork } from "./now-playing";
import { playbarSelectors } from "./playbar-controls";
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

// Lyrics, the sidebar and its background share the normalized track.
// Probe embedded artwork and observe the playbar once for all of them.
const localCovers = new WeakMap<Track, ReturnType<typeof createLocalCover>>();
const { subscribe: watchReplacement, notify: syncLocalCovers } = createChangeListeners();
export { syncLocalCovers };

function createLocalCover(track: Track) {
  const listeners = new Set<() => void>();
  let displayed = track;
  let stop: (() => void) | undefined;
  function watch() {
    let active = true;
    let observer: MutationObserver | undefined;
    let playbar: Element | null = null;
    let image: HTMLImageElement | undefined;
    let unwatch: (() => void) | undefined;
    function show(cover: string) {
      if (cover === displayed.cover) return;
      displayed = cover === track.cover ? track : { ...track, cover };
      for (const notify of listeners) notify();
    }
    function update() {
      if (!active || !playbar?.isConnected) return;
      // Narrow the observer if only the outer bar existed at first.
      if (!playbar.matches(".main-nowPlayingBar-left") && playbar.querySelector(".main-nowPlayingBar-left")) {
        detach();
        return attach();
      }
      show(findLocalPlaybarArtwork(track, playbar) ?? "");
    }
    function detach() {
      observer?.disconnect();
      playbar?.removeEventListener("load", update, true);
      playbar?.removeEventListener("error", update, true);
      playbar = null;
    }
    function attach() {
      if (playbar?.isConnected) return;
      detach();
      playbar = document.querySelector(".main-nowPlayingBar-left") ??
        document.querySelector(`.main-nowPlayingBar-nowPlayingBar, ${playbarSelectors.bar}`);
      if (!playbar) {
        if (displayed === track) show("");
        return;
      }
      observer ??= new MutationObserver(update);
      observer.observe(playbar, { childList: true, subtree: true, characterData: true, attributeFilter: ["src", "srcset"] });
      playbar.addEventListener("load", update, true);
      playbar.addEventListener("error", update, true);
      show(findLocalPlaybarArtwork(track, playbar) ?? "");
    }
    function watchPlaybar() {
      if (!active) return;
      image = undefined;
      // Reuse the host's layout observer for a late or replaced playbar.
      unwatch = watchReplacement(attach);
      attach();
    }
    if (track.cover) {
      image = new Image();
      image.src = track.cover;
      void image.decode().then(() => { image = undefined; }, watchPlaybar);
    } else {
      watchPlaybar();
    }
    return () => {
      active = false;
      image?.removeAttribute("src");
      unwatch?.();
      detach();
    };
  }
  function subscribe(notify: () => void) {
    listeners.add(notify);
    if (listeners.size === 1) stop = watch();
    return () => {
      listeners.delete(notify);
      if (listeners.size) return;
      stop?.();
      stop = undefined;
      displayed = track;
    };
  }
  return { subscribe, snapshot: () => displayed };
}

function useLocalCover(track: Track | null) {
  let source: ReturnType<typeof createLocalCover> | undefined;
  if (track?.local && (!track.cover || isLocalArtwork(track.cover))) {
    source = localCovers.get(track);
    if (!source) localCovers.set(track, source = createLocalCover(track));
  }
  return useSyncExternalStore<Track | undefined>(source?.subscribe ?? noSubscription, source?.snapshot ?? noSnapshot) ?? track;
}

export function usePlayback(host: Host, watchNarration = false) {
  const state = playbackState(host);
  const { track, playing, narrating: narration } = useSyncExternalStore(state.subscribe, state.snapshot);
  const narrating = watchNarration && narration;
  const displayTrack = useLocalCover(narrating ? null : track);
  return { track: displayTrack, playing, narrating };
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
