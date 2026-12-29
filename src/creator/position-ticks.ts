import { watchPlaybackFrames } from "../playback-frames";

type Receive = (position: number) => void;

export function createPositionTicks(view: Window, read: () => number, watch: (listener: () => void) => () => void,
  canShare: () => boolean) {
  const paused = new Set<{ receive: Receive; joined: number }>();
  let tick = 0;
  let timer: number;

  function poll() {
    // A pending seek can settle between two reads even at the same time.
    // Share only a settled position. Keep reading during transport changes.
    let position: number | undefined;
    tick++;
    for (const { receive, joined } of paused) {
      // Listeners added during this tick already read once on mount.
      if (joined === tick) break;
      try {
        const sample = position ?? read();
        if (position === undefined && canShare()) position = sample;
        receive(sample);
      } catch (error) { reportError(error); }
    }
  }

  function watchPaused(receive: Receive) {
    if (!paused.size) timer = view.setInterval(poll, 100);
    const listener = { receive, joined: tick };
    paused.add(listener);
    return () => {
      if (paused.delete(listener) && !paused.size) view.clearInterval(timer);
    };
  }

  return (playing: boolean, interval: number, receive: Receive) => {
    const update = () => receive(read());
    const unwatch = watch(update);
    update();
    const stop = playing ? watchPlaybackFrames(view, interval, update) : watchPaused(receive);
    return () => { stop(); unwatch(); };
  };
}
