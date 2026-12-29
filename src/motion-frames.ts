import { cappedFps } from "./lyssna/frame-cap";
import { watchArtwork } from "./watch-artwork";

type Output = {
  lastPaint: number;
  resize: (size: DOMRectReadOnly) => void;
  paint: (videoWidth: number, videoHeight: number, dpr: number) => boolean;
};

const clocks = new WeakMap<HTMLVideoElement, ReturnType<typeof createClock>>();

function createOutput(video: HTMLVideoElement, context: CanvasRenderingContext2D, ready: () => void) {
  const { canvas } = context;
  let size: DOMRectReadOnly;
  const output: Output = { lastPaint: -Infinity, resize, paint };
  let width = canvas.width, height = canvas.height;
  let sourceWidth = 0, sourceHeight = 0, ratio = 0;

  function resize(box: DOMRectReadOnly) {
    size = box;
    ratio = 0;
  }

  function paint(videoWidth: number, videoHeight: number, dpr: number) {
    if (videoWidth !== sourceWidth || videoHeight !== sourceHeight || ratio !== dpr) {
      sourceWidth = videoWidth;
      sourceHeight = videoHeight;
      ratio = dpr;
      // Keep object-fit: cover and round up in 64 pixel steps to limit reallocations.
      const desiredWidth = 64 * Math.ceil(size.width * dpr / 64);
      const desiredHeight = 64 * Math.ceil(size.height * dpr / 64);
      const scale = Math.min(1, Math.max(desiredWidth / videoWidth, desiredHeight / videoHeight));
      const nextWidth = Math.ceil(videoWidth * scale);
      const nextHeight = Math.ceil(videoHeight * scale);
      if (width !== nextWidth) canvas.width = width = nextWidth;
      if (height !== nextHeight) canvas.height = height = nextHeight;
    }
    try { context.drawImage(video, 0, 0, width, height); } catch { return false; }
    if (output.lastPaint === -Infinity) ready();
    return true;
  }

  return output;
}

/** The sidebar and playbar can display the same decoder at different sizes. */
function createClock(video: HTMLVideoElement) {
  const outputs = new Set<Output>();
  const page = video.ownerDocument;
  const view = page.defaultView ?? window;
  let videoFrames = typeof video.requestVideoFrameCallback === "function";
  let callback: number | undefined;
  let lastDraw = -Infinity;
  let surfaces = 0;

  function stop() {
    if (callback === undefined) return;
    if (videoFrames) video.cancelVideoFrameCallback(callback);
    else view.cancelAnimationFrame(callback);
    callback = undefined;
  }

  function schedule() {
    if (!outputs.size || page.hidden || video.paused || video.ended) return stop();
    if (callback === undefined)
      callback = videoFrames ? video.requestVideoFrameCallback(frame) : view.requestAnimationFrame(frame);
  }

  function draw(now: number, interval: number, resized?: Output) {
    let width = 0, height = 0, dpr = 0;
    for (const output of outputs) {
      if (resized && resized !== output) continue;
      if (now - output.lastPaint < interval) continue;
      // Read the source just once and only when a frame is due.
      if (!width) {
        if (page.hidden || video.readyState < video.HAVE_CURRENT_DATA) return;
        width = video.videoWidth;
        height = video.videoHeight;
        if (!width || !height) return;
        dpr = view.devicePixelRatio;
      }
      if (output.paint(width, height, dpr)) output.lastPaint = lastDraw = now;
    }
  }

  function frame(now: number) {
    callback = undefined;
    draw(now, 1000 / cappedFps(videoFrames ? 60 : 30) - 1);
    schedule();
  }

  function refresh() {
    draw(view.performance.now(), 0);
    schedule();
  }

  const unwatch = watchArtwork(video, refresh, "timeupdate", () => {
    if (!videoFrames || !outputs.size || video.paused || page.hidden || view.performance.now() - lastDraw < 320) return;
    // Some webviews stop frame callbacks when only a canvas shows the video.
    stop();
    videoFrames = false;
    refresh();
  });

  return (context: CanvasRenderingContext2D, ready: () => void) => {
    const { canvas } = context;
    const output = createOutput(video, context, ready);
    const sizes = new ResizeObserver(([entry]) => {
      const box = entry.contentRect;
      if (box.width && box.height) {
        output.resize(box);
        outputs.add(output);
        draw(view.performance.now(), 0, output);
      } else outputs.delete(output);
      schedule();
    });
    surfaces++;
    sizes.observe(canvas);
    return () => {
      sizes.disconnect();
      outputs.delete(output);
      if (!outputs.size) stop();
      surfaces--;
      if (!surfaces) {
        unwatch();
        clocks.delete(video);
      }
      canvas.width = canvas.height = 0;
    };
  };
}

export function paintMotion(video: HTMLVideoElement, context: CanvasRenderingContext2D, ready: () => void) {
  let attach = clocks.get(video);
  if (!attach) {
    attach = createClock(video);
    clocks.set(video, attach);
  }
  return attach(context, ready);
}
