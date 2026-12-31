import type { RefObject } from "react";
import Kawarp from "../../vendor/kawarp-core-1.4.0";
import { listen, onVisibilityChange } from "../listen";
import { motionPreference } from "../motion-preference";
import { cappedFps } from "./frame-cap";
import { onWindowActivity, windowActivity } from "./window-activity";

/** One clock per surface. Popouts have their own document and display rate. */
export function watchAmbience(
  canvas: HTMLCanvasElement,
  motion: RefObject<boolean>,
  following: RefObject<HTMLVideoElement | null>,
  onStartError: () => void,
) {
  const page = canvas.ownerDocument;
  const view = page.defaultView ?? window;
  const main = view === window;
  const reduced = motionPreference(view);
  let frame = 0,
    nextFrame = 0,
    resizeFrame = 0,
    resizePending = false,
    visible = true,
    active = false,
    animating = false,
    disposed = false;

  const drawable = () => visible && !page.hidden && (!main || !windowActivity().minimized);
  // A still cover needs only the final output and any real crossfade.
  // A video can deliver its first frame before a poster is available.
  const running = () => engine.fading || (animating && (engine.hasImage || following.current));

  function tick(time: number) {
    if (!active || disposed) return;
    if (time >= nextFrame - 1) {
      if (resizePending) measure();
      engine.renderFrame();
      if (!running()) return;
      // Keep the cadence on high-refresh displays without drawing missed frames.
      const interval = 1000 / cappedFps(60);
      nextFrame = (time - nextFrame < interval ? nextFrame : time) + interval;
    }
    frame = view.requestAnimationFrame(tick);
  }

  // Search only while this surface can be seen. A video can be
  // replaced while hidden, so check once before the first visible draw.
  // True means a new source is ready and needs a draw.
  let search: (() => boolean | void) | undefined;
  let stopSearch: (() => void) | undefined;

  function checkVideo() {
    if (active && search?.()) restart();
  }

  function scheduleSearch() {
    stopSearch?.();
    stopSearch = undefined;
    if (!active || !search) return;
    // Media events don't bubble. Capture the first frame in the same document
    // or shadow tree, including the shared decoder outside the sidebar.
    const root = canvas.getRootNode();
    // Expanding lyrics or swapping the sidebar cover can also hide and
    // reveal the same decoded video without another loadeddata event.
    const ready = (event: Event) => {
      if ((event.target as Node | null)?.nodeName === "VIDEO" &&
          (event.type !== "playing" || event.target !== following.current)) checkVideo();
    };
    const cleared = (event: Event) => {
      if (event.target === following.current) checkVideo();
    };
    const remove = [
      listen(root, "loadeddata", ready, true), listen(root, "playing", ready, true),
      listen(root, "emptied", cleared, true), listen(root, "pause", cleared, true),
    ];
    // Spotify can also move a ready video or change its visibility silently.
    const timer = setInterval(checkVideo, 500);
    stopSearch = () => {
      for (const stop of remove) stop();
      clearInterval(timer);
    };
  }

  function follow(next?: () => boolean | void) {
    search = next;
    scheduleSearch();
    checkVideo();
  }

  function restart() {
    if (disposed) return;
    view.cancelAnimationFrame(frame);
    if (resizePending) measure();
    const shown = drawable();
    if (active !== shown) {
      active = shown;
      scheduleSearch();
      if (active) search?.();
    }
    if (!active) {
      engine.pause();
      return;
    }
    nextFrame = view.performance.now() + 1000 / cappedFps(60);
    // Both the playback effect and the media query restart this clock.
    animating = motion.current && !reduced.matches;
    engine.restart(!!following.current && animating);
    if (running()) frame = view.requestAnimationFrame(tick);
  }

  function measure() {
    resizePending = false;
    const box = canvas.getBoundingClientRect();
    const minimized = main ? windowActivity().minimized : page.hidden;
    const longest = minimized ? 320 : 640;
    const scale = Math.min(1, longest / Math.max(1, box.width, box.height));
    const width = Math.max(1, Math.round(box.width * scale));
    const height = Math.max(1, Math.round(box.height * scale));
    // Focus and layout notifications can repeat without a pixel changing.
    if (canvas.width === width && canvas.height === height) return false;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    return true;
  }

  function resize() {
    if (!disposed && (measure() || active !== drawable())) restart();
  }

  function settleSize() {
    // A running clock will redraw at the configured frame rate.
    if (active && running()) resizePending = true;
    else resize();
  }

  // CSS scales the artwork in normalized coordinates. Wait for a frame
  // without another size change before reallocating the drawing buffer.
  const sizes = new ResizeObserver(() => {
    view.cancelAnimationFrame(resizeFrame);
    resizePending = false;
    // A surface first mounted while hidden needs its first real size now.
    if (canvas.width <= 1 || canvas.height <= 1) return resize();
    resizeFrame = view.requestAnimationFrame(() => {
      resizeFrame = view.requestAnimationFrame(settleSize);
    });
  });
  const observer = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1]?.isIntersecting ?? false;
    if (active !== drawable()) restart();
  });
  // CSS sets the display size. Allocate WebGL at that size on the first draw.
  measure();
  const engine = new Kawarp(canvas, onStartError);
  sizes.observe(canvas);
  observer.observe(canvas);
  restart();
  const detach = [
    onVisibilityChange(resize, page),
    listen(reduced, "change", restart),
  ];
  if (main) detach.push(onWindowActivity(resize));
  else detach.push(listen(view, "focus", resize), listen(view, "blur", resize));

  function stop() {
    disposed = true;
    active = false;
    view.cancelAnimationFrame(resizeFrame);
    stopSearch?.();
    view.cancelAnimationFrame(frame);
    sizes.disconnect();
    observer.disconnect();
    for (const remove of detach) remove();
    engine.dispose();
  }
  return { engine, restart, follow, stop };
}
