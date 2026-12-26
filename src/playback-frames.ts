import { frameDue } from "./lyssna/frame-cap";

type Listener = (now: number) => void;

// Each document has its own animation clock. Popouts keep ticking even if
// Spotify's main window is hidden. Stop requesting frames with the last user.
const clocks = new WeakMap<Window, { frame: number; listeners: Set<Listener> }>();

export function watchPlaybackFrames(view: Window, interval: number, update: () => void) {
  // Static lyrics only need occasional queue and credit updates.
  if (interval >= 100) {
    const timer = view.setInterval(() => {
      if (!view.document.hidden) update();
    }, interval);
    return () => view.clearInterval(timer);
  }

  let clock = clocks.get(view);
  if (!clock) {
    const shared = { frame: 0, listeners: new Set<Listener>() };
    const tick = (now: number) => {
      shared.frame = view.requestAnimationFrame(tick);
      for (const notify of shared.listeners) {
        try { notify(now); }
        catch (error) { reportError(error); }
      }
    };
    shared.frame = view.requestAnimationFrame(tick);
    clocks.set(view, shared);
    clock = shared;
  }

  let last = view.performance.now();
  const notify = (now: number) => {
    if (now - last < interval - 1 || !frameDue(last, now)) return;
    last = now;
    update();
  };
  clock.listeners.add(notify);
  return () => {
    if (!clock.listeners.delete(notify) || clock.listeners.size) return;
    view.cancelAnimationFrame(clock.frame);
    clocks.delete(view);
  };
}
