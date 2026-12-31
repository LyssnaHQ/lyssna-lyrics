import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { listen } from "./listen";
import { IS_MAC } from "./platform";
import { cappedFps } from "./lyssna/frame-cap";
import { watchArtwork } from "./watch-artwork";

export function CanvasBackdrop({ video, cover, brightness, animate }: {
  video: HTMLVideoElement | null; cover?: string; brightness: number; animate: boolean;
}) {
  const surface = useRef<HTMLCanvasElement>(null);
  const light = Math.min(1, (166 / 255) * brightness / 100);
  useLayoutEffect(() => {
    const canvas = surface.current!;
    return () => { canvas.width = canvas.height = 0; };
  }, []);
  useLayoutEffect(() => {
    const canvas = surface.current;
    if (!video || !canvas) return;
    // This surface only draws video. Let Chromium choose accelerated storage.
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return;
    const page = video.ownerDocument;
    const view = page.defaultView ?? window;
    const frameWidth = 80;
    const retention = 0.7;
    let { width, height } = canvas;
    let lastDraw = -Infinity;
    let backdropFps = IS_MAC ? 15 : 30;
    let drawCost = 0;

    // Sample the video already playing in the foreground at a small size.
    const draw = (now: number, fps?: number) => {
      if (fps && now - lastDraw < 1000 / cappedFps(backdropFps) - 1) return;
      if (page.hidden || video.readyState < video.HAVE_CURRENT_DATA) return;
      const { videoWidth, videoHeight } = video;
      if (!videoWidth || !videoHeight) return;
      const scale = 1.3 * Math.max(width / videoWidth, height / videoHeight);
      const drawnWidth = videoWidth * scale;
      const drawnHeight = videoHeight * scale;
      const primed = lastDraw !== -Infinity;
      if (!primed) {
        context.globalAlpha = 1;
        if (!IS_MAC) context.filter = `blur(5px) saturate(2.5) brightness(${light})`;
      } else if (IS_MAC) {
        // Keep the original 30 fps blend time as the sampling rate changes.
        context.globalAlpha = 1 - retention ** Math.max(1, (now - lastDraw) * 30 / 1000);
      }
      const start = IS_MAC ? view.performance.now() : 0;
      context.drawImage(video, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
      if (IS_MAC && primed) {
        // Smooth out isolated stalls and require headroom before speeding up.
        drawCost += (view.performance.now() - start - drawCost) / 8;
        if (drawCost > 8) backdropFps = 5;
        else if (drawCost < 2) backdropFps = 15;
        else if ((backdropFps === 15 && drawCost > 4) || (backdropFps === 5 && drawCost < 5)) backdropFps = 10;
      }
      if (!primed) {
        canvas.dataset.painted = "";
        // A fixed blend can stay on the context for every subsequent frame.
        if (!IS_MAC) context.globalAlpha = 1 - retention;
      }
      lastDraw = now;
    };

    const reset = () => {
      stop();
      lastDraw = -Infinity;
      delete canvas.dataset.painted;
    };
    const { stop, refresh, unwatch } = watchArtwork(video, () => animate, draw, "emptied", reset);

    // Resizing or restoring the context clears its filter, opacity and pixels.
    const redraw = () => {
      reset();
      refresh();
    };
    const resize = ([{ contentRect }]: ResizeObserverEntry[]) => {
      const nextHeight = Math.max(1, Math.round(frameWidth * contentRect.height / Math.max(1, contentRect.width)));
      if (width === frameWidth && height === nextHeight) return;
      if (width !== frameWidth) canvas.width = width = frameWidth;
      canvas.height = height = nextHeight;
      redraw();
    };
    const unlisten = listen(canvas, "contextrestored", redraw);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    // A queued video may already have delivered loadeddata. Reuse the
    // measured surface and paint its first frame before the next display.
    if (width === frameWidth && height) refresh();
    return () => {
      reset();
      observer.disconnect();
      unlisten();
      unwatch();
    };
  }, [animate, light, video]);

  return <div className="lyrics-canvas-backdrop" aria-hidden="true"
    style={{ "--canvas-backdrop-brightness": light } as CSSProperties}>
    {cover && <img src={cover} alt="" />}
    <canvas ref={surface} data-css-blur={IS_MAC || undefined} />
  </div>;
}
