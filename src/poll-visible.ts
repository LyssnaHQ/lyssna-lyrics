import { onVisibilityChange } from "./listen";

// Skip hidden ticks without moving the next visible one. The player and a
// popout can be on different clocks and hidden independently.
export function pollVisible(update: () => void, interval: number, view: Window = window, refreshOnShow = true) {
  const page = view.document;
  const start = view.performance.now();
  let timer: number | undefined;
  let resume: number | undefined;
  const tick = () => { if (!page.hidden) update(); };
  const run = () => { timer = view.setInterval(tick, interval); };
  const stop = () => {
    view.clearTimeout(resume);
    view.clearInterval(timer);
    resume = timer = undefined;
  };
  if (!page.hidden) run();
  const unwatch = onVisibilityChange(() => {
    stop();
    if (page.hidden) return;
    const elapsed = view.performance.now() - start;
    resume = view.setTimeout(() => {
      resume = undefined;
      run();
      tick();
    }, Math.ceil(interval - elapsed % interval));
    if (refreshOnShow) update();
  }, page);
  return () => {
    unwatch();
    stop();
  };
}
