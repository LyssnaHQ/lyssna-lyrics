import type { Host, Track } from "./host";

type Snapshot = { track: Track | null; playing: boolean; narrating: boolean };

function sameTrack(old: Track | null, next: Track | null) {
  return next?.id === old?.id && next?.dj === old?.dj && next?.cover === old?.cover &&
    next?.title === old?.title && next?.artist === old?.artist && next?.artists === old?.artists &&
    next?.artistUri === old?.artistUri && next?.album === old?.album && next?.year === old?.year &&
    next?.isrc === old?.isrc && next?.albumUri === old?.albumUri && next?.albumUpc === old?.albumUpc;
}

function createPlaybackState(host: Host) {
  const listeners = new Set<() => void>();
  let stop: (() => void) | undefined;
  let current: Snapshot | undefined;
  let dirty = true;
  let pending = false;

  // Normalize metadata once for all visible roots. Keep the track identity
  // on pause and keep the entire snapshot on queue or progress updates.
  function snapshot() {
    if (!dirty && current) return current;
    const next = host.track();
    const track = current && sameTrack(current.track, next) ? current.track : next;
    const playing = host.playing();
    const narrating = host.djNarrating();
    dirty = false;
    if (!current || current.track !== track || current.playing !== playing || current.narrating !== narrating)
      current = { track, playing, narrating };
    return current;
  }

  function update() {
    // Spotify can emit state, track and play/pause together. Queue and
    // Canvas subscribers also need events that don't change the snapshot.
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      dirty = true;
      for (const notify of listeners) notify();
    });
  }

  function subscribe(notify: () => void) {
    if (!listeners.size) {
      const stopPlayer = host.watchControls(update, true);
      const stopQueue = host.watchQueue(update);
      stop = () => { stopPlayer(); stopQueue(); };
      dirty = true;
    }
    listeners.add(notify);
    return () => {
      listeners.delete(notify);
      if (listeners.size) return;
      stop?.();
      stop = undefined;
      current = undefined;
    };
  }
  return { snapshot, subscribe };
}

const states = new WeakMap<Host, ReturnType<typeof createPlaybackState>>();

export function playbackState(host: Host) {
  let state = states.get(host);
  if (!state) states.set(host, state = createPlaybackState(host));
  return state;
}
