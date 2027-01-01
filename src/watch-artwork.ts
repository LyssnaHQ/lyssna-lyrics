import { onVisibilityChange } from "./listen";

const playbackEvents = ["loadeddata", "playing", "pause", "seeked"];

/** Keep a single callback pending while the video and its output are active. */
export function watchArtwork(
  video: HTMLVideoElement,
  active: () => boolean,
  draw: (now: number, fps?: number) => void,
  event: "timeupdate" | "emptied",
  handle: () => void,
) {
  const page = video.ownerDocument;
  const view = page.defaultView ?? window;
  let videoFrames = typeof video.requestVideoFrameCallback === "function"
    && typeof video.cancelVideoFrameCallback === "function";
  let callback: number | undefined;

  function stop() {
    if (callback === undefined) return;
    if (videoFrames) video.cancelVideoFrameCallback(callback);
    else view.cancelAnimationFrame(callback);
    callback = undefined;
  }

  function schedule() {
    if (!active() || page.hidden || video.paused || video.ended) return stop();
    // A stalled decoder won't send video frames. Let playing restart the
    // animation-frame fallback too, instead of repainting the last sample.
    if (!videoFrames && video.readyState < video.HAVE_FUTURE_DATA) return stop();
    if (callback === undefined)
      callback = videoFrames ? video.requestVideoFrameCallback(frame) : view.requestAnimationFrame(frame);
  }

  function frame(now: number) {
    callback = undefined;
    draw(now, videoFrames ? 60 : 30);
    schedule();
  }

  // Playing often follows loadeddata or promotion in the same frame.
  // Keep that draw within the cap. Pause and seek still update immediately.
  function refresh(event?: Event) {
    draw(view.performance.now(), event?.type === "playing" ? (videoFrames ? 60 : 30) : undefined);
    schedule();
  }

  function useAnimationFrames() {
    if (!videoFrames) return;
    stop();
    videoFrames = false;
    refresh();
  }

  function unwatch() {
    stop();
    for (const name of playbackEvents) video.removeEventListener(name, refresh);
    video.removeEventListener(event, handle);
    stopVisibility();
  }

  for (const name of playbackEvents) video.addEventListener(name, refresh);
  video.addEventListener(event, handle);
  const stopVisibility = onVisibilityChange(refresh, page);
  return { stop, schedule, refresh, useAnimationFrames, unwatch };
}
