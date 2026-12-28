import type { RefObject } from "react";
import type Kawarp from "../../vendor/kawarp-core-1.4.0";
import { listen } from "../listen";
import { motionPreference } from "../motion-preference";
import { cappedFps } from "./frame-cap";
import { onWindowActivity, windowActivity } from "./window-activity";

/** One clock per surface. Popouts have their own document and display rate. */
export function watchAmbience(
  canvas: HTMLCanvasElement,
  engine: Kawarp,
  motion: RefObject<boolean>,
  following: RefObject<HTMLVideoElement | null>,
) {
  const page = canvas.ownerDocument;
  const view = page.defaultView ?? window;
  const main = view === window;
  const reduced = motionPreference(view);
  let frame = 0,
    nextFrame = 0,
    visible = true,
    active = false,
    disposed = false;

  const drawable = () => visible && !page.hidden && (!main || !windowActivity().minimized);
  const animating = () => motion.current && !reduced.matches;
  // A still cover needs only the final output and any real crossfade.
  // A video can deliver its first frame before a poster is available.
  const running = () => engine.fading || (animating() && (engine.hasImage || following.current));

  function tick(time: number) {
    if (!active || disposed) return;
    if (time >= nextFrame - 1) {
      engine.renderFrame();
      if (!running()) return;
      // Keep the cadence on high-refresh displays without drawing missed frames.
      const interval = 1000 / cappedFps(60);
      nextFrame = (time - nextFrame < interval ? nextFrame : time) + interval;
    }
    frame = view.requestAnimationFrame(tick);
  }

  function restart() {
    if (disposed) return;
    view.cancelAnimationFrame(frame);
    active = drawable();
    if (!active) {
      engine.pause();
      return;
    }
    nextFrame = view.performance.now() + 1000 / cappedFps(60);
    engine.restart(!!following.current && animating());
    if (running()) frame = view.requestAnimationFrame(tick);
  }

  function resize() {
    if (disposed) return;
    const box = canvas.getBoundingClientRect();
    const minimized = main ? windowActivity().minimized : page.hidden;
    const longest = minimized ? 320 : 640;
    const scale = Math.min(1, longest / Math.max(1, box.width, box.height));
    const width = Math.max(1, Math.round(box.width * scale));
    const height = Math.max(1, Math.round(box.height * scale));
    // Focus and layout notifications can repeat without a pixel changing.
    if (canvas.width === width && canvas.height === height && active === drawable()) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    restart();
  }

  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);
  resize();
  const observer = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1]?.isIntersecting ?? false;
    if (active !== drawable()) restart();
  });
  observer.observe(canvas);
  const detach = [
    listen(page, "visibilitychange", resize),
    listen(reduced, "change", restart),
  ];
  if (main) detach.push(onWindowActivity(resize));
  else detach.push(listen(view, "focus", resize), listen(view, "blur", resize));

  function stop() {
    disposed = true;
    view.cancelAnimationFrame(frame);
    sizes.disconnect();
    observer.disconnect();
    for (const remove of detach) remove();
  }
  return { restart, stop };
}
