import { createChangeListeners } from "./change-listeners";
import type { Host } from "./host";

export type WrappedCue = { trackId: string; positionMs: number; requestedAt: number };
const playbackCues = new WeakMap<Host, WrappedCue>();
const cueListeners = createChangeListeners();

export const subscribeWrappedCue = cueListeners.subscribe;

export function currentWrappedCue(host: Host, trackId: string) {
  const cue = playbackCues.get(host);
  return cue?.trackId === trackId ? cue : undefined;
}

export function setWrappedCue(host: Host, cue?: WrappedCue) {
  if (cue) playbackCues.set(host, cue);
  else if (!playbackCues.delete(host)) return;
  cueListeners.notify();
}
