import { useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import { createChangeListeners } from "./change-listeners";
import { listen } from "./listen";
import { motionPreference } from "./motion-preference";
import { IS_MAC } from "./platform";
import { cappedFps } from "./lyssna/frame-cap";
import { watchArtwork } from "./watch-artwork";

// The foreground video and backdrop are siblings. Connect them during
// ref attachment so a promotion can paint without rendering lyrics again.
export function createCanvasSource() {
  const { subscribe, notify } = createChangeListeners();
  let video: HTMLVideoElement | null = null;
  return {
    subscribe,
    read: () => video,
    attach(next: HTMLVideoElement | null) {
      if (video === next) return;
      video = next;
      notify();
    },
    follow(start: (video: HTMLVideoElement, changed: boolean) => (() => void) | undefined) {
      let stop: (() => void) | undefined;
      function sync(changed = true) {
        stop?.();
        stop = video ? start(video, changed) : undefined;
      }
      sync(false);
      const remove = subscribe(sync);
      return () => { remove(); stop?.(); };
    },
  };
}

// Fade just the last small sample. The previous decoder and its network
// requests can be released immediately, even when skipping rapidly.
function fadeBackdrop(canvas: HTMLCanvasElement, view: Window, done: () => void) {
  const motion = motionPreference(view);
  if (motion.matches || !canvas.hasAttribute("data-painted") || !canvas.animate) return;
  const last = canvas.cloneNode(false) as HTMLCanvasElement;
  const context = last.getContext("2d", { alpha: false });
  if (!context) return;
  try { context.drawImage(canvas, 0, 0); }
  catch { return; }
  canvas.after(last);
  const fade = last.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, easing: "ease-out", fill: "forwards" });
  function clear() {
    fade.onfinish = fade.oncancel = null;
    fade.cancel();
    last.remove();
    motion.removeEventListener("change", clear);
    done();
  }
  fade.onfinish = fade.oncancel = clear;
  motion.addEventListener("change", clear);
  return clear;
}

export function CanvasBackdrop({ source, cover, brightness, animate, crossfade }: {
  source: ReturnType<typeof createCanvasSource>; cover?: string; brightness: number; animate: boolean; crossfade: boolean;
}) {
  const surface = useRef<HTMLCanvasElement>(null);
  const light = Math.min(1, (166 / 255) * brightness / 100);
  const fallback = useMemo(() => cover && `url(${JSON.stringify(cover)})`, [cover]);
  useLayoutEffect(() => {
    const canvas = surface.current!;
    return () => { canvas.width = canvas.height = 0; };
  }, []);
  useLayoutEffect(() => source.follow((video, changed) => {
    const canvas = surface.current;
    // Keep the last blur through an empty player update. A new video
    // starts with its own cover until its first frame is drawable.
    if (!canvas) return;
    // This surface only draws video. Let Chromium choose accelerated storage.
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return;
    let lost = context.isContextLost?.() ?? false;
    const page = video.ownerDocument;
    const view = page.defaultView ?? window;
    let stopFade: (() => void) | undefined;
    if (changed && animate && crossfade && !page.hidden && !lost &&
      video.autoplay && video.readyState >= video.HAVE_CURRENT_DATA) {
      stopFade = fadeBackdrop(canvas, view, () => { stopFade = undefined; });
    }
    delete canvas.dataset.painted;
    const retention = 0.7;
    let { width, height } = canvas;
    let measured = width > 0 && height > 0;
    let resizeFrame = 0;
    let lastDraw = -Infinity;
    let backdropFps = IS_MAC ? 15 : 30;
    let drawCost = 0;

    // Sample the video already playing in the foreground at a small size.
    const draw = (now: number, fps?: number) => {
      if (fps && now - lastDraw < 1000 / cappedFps(backdropFps) - 1) return;
      if (lost || !measured || page.hidden || !video.isConnected || video.readyState < video.HAVE_CURRENT_DATA) return;
      const { videoWidth, videoHeight } = video;
      if (!videoWidth || !videoHeight) return;
      const scale = 1.3 * Math.max(width / videoWidth, height / videoHeight);
      const drawnWidth = videoWidth * scale;
      const drawnHeight = videoHeight * scale;
      const primed = lastDraw !== -Infinity;
      // A paused seek has no following frames to finish a blend.
      const replace = !primed || (!fps && video.paused);
      if (!primed && !IS_MAC) context.filter = `blur(5px) saturate(2.5) brightness(${light})`;
      if (replace) context.globalAlpha = 1;
      else if (IS_MAC) {
        // Keep the original 30 fps blend time as the sampling rate changes.
        context.globalAlpha = 1 - retention ** Math.max(1, (now - lastDraw) * 30 / 1000);
      }
      const start = IS_MAC ? view.performance.now() : 0;
      try {
        context.drawImage(video, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
      } catch {
        // A source swap can invalidate a decoded frame. Retry on the next draw.
        return;
      } finally {
        if (replace && !IS_MAC) context.globalAlpha = 1 - retention;
      }
      if (IS_MAC && !replace) {
        // Smooth out isolated stalls and require headroom before speeding up.
        drawCost += (view.performance.now() - start - drawCost) / 8;
        if (drawCost > 8) backdropFps = 5;
        else if (drawCost < 2) backdropFps = 15;
        else if ((backdropFps === 15 && drawCost > 4) || (backdropFps === 5 && drawCost < 5)) backdropFps = 10;
      }
      if (!primed) canvas.dataset.painted = "";
      lastDraw = now;
    };

    const reset = () => {
      stopFade?.();
      stop();
      lastDraw = -Infinity;
      delete canvas.dataset.painted;
    };
    const { stop, refresh, unwatch } = watchArtwork(video, () => !lost && measured && animate, draw, "emptied", reset);

    // Resizing or restoring the context clears its filter, opacity and pixels.
    const redraw = () => {
      reset();
      refresh();
    };
    const resize = ([{ contentRect }]: ResizeObserverEntry[]) => {
      view.cancelAnimationFrame(resizeFrame);
      const { width: w, height: h } = contentRect;
      if (!w || !h) {
        measured = false;
        return stop();
      }
      // Keep the normal 80px sample width. Bound portrait surfaces too,
      // even when the main column shrinks to a sliver during a slide.
      const scale = Math.min(80 / w, 240 / h);
      const nextWidth = Math.max(1, Math.round(w * scale));
      const nextHeight = Math.max(1, Math.round(h * scale));
      if (width === nextWidth && height === nextHeight) {
        if (!measured) {
          measured = true;
          refresh();
        }
        return;
      }
      const apply = () => {
        measured = true;
        if (width !== nextWidth) canvas.width = width = nextWidth;
        if (height !== nextHeight) canvas.height = height = nextHeight;
        redraw();
      };
      if (!measured) return apply();
      // Stretch the existing blur until a full frame passes without resizing.
      resizeFrame = view.requestAnimationFrame(() => {
        resizeFrame = view.requestAnimationFrame(apply);
      });
    };
    const stopLoss = listen(canvas, "contextlost", () => { lost = true; reset(); });
    const stopRestore = listen(canvas, "contextrestored", () => { lost = false; redraw(); });
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    // A queued video may already have delivered loadeddata. Reuse the
    // measured surface and paint its first frame before the next display.
    if (measured) refresh();
    if (lastDraw === -Infinity) stopFade?.();
    return () => {
      stopFade?.();
      view.cancelAnimationFrame(resizeFrame);
      observer.disconnect();
      stopLoss();
      stopRestore();
      unwatch();
    };
  }), [animate, crossfade, light, source]);

  return <div className="lyrics-canvas-backdrop" aria-hidden="true"
    style={{ "--canvas-backdrop-brightness": light, "--canvas-backdrop-cover": fallback } as CSSProperties}>
    <canvas ref={surface} width={0} height={0} data-css-blur={IS_MAC || undefined} />
  </div>;
}
