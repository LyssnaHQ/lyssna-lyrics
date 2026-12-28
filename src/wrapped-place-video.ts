import { isString } from "./value-types";
import { onAbort } from "./listen";
import { startScriptWorker } from "./inline-assets";
import decoderSource from "./wrapped-place-decoder.worker.ts?panel-worker";

export type SoftwareScene = {
  canvas: HTMLCanvasElement;
  paused(): boolean;
  onTime(seconds: number): void;
  onFailure(): void;
  onEnd?(): void;
};

export async function playSoftwareScene({ canvas, paused, onTime, onFailure, onEnd }: SoftwareScene, parts: ArrayBuffer[], signal: AbortSignal) {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context || !globalThis.VideoFrame) throw new Error("Software video is unavailable.");
  signal.throwIfAborted();
  const worker = startScriptWorker(decoderSource);
  return new Promise<() => void>((resolve, reject) => {
    let next: VideoFrame | undefined;
    let animation = 0;
    let lastTick: number | undefined;
    let time = 0;
    let started = false;
    let firstFrame = window.setTimeout(() => fail(), 8_000);

    function stop() {
      worker.terminate();
      window.cancelAnimationFrame(animation);
      window.clearTimeout(firstFrame);
      next?.close();
      removeAbort();
    }

    function abort() {
      stop();
      reject(signal.reason);
    }

    function fail() {
      stop();
      if (started) onFailure();
      else reject(new Error("The Wrapped video couldn't be decoded."));
    }

    function replay() {
      if (signal.aborted) return;
      time = 0;
      lastTick = undefined;
      worker.postMessage("replay");
    }

    function tick(now: number) {
      const frame = next;
      if (!frame || signal.aborted) return;
      const running = !paused();
      if (running && lastTick !== undefined) time += Math.min(100, now - lastTick);
      lastTick = running ? now : undefined;
      if (frame.timestamp === 0 || (running && time >= frame.timestamp / 1_000)) {
        try {
          if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
            canvas.width = frame.displayWidth;
            canvas.height = frame.displayHeight;
          }
          context!.drawImage(frame, 0, 0);
        } catch {
          fail();
          return;
        }
        next = undefined;
        frame.close();
        onTime(time / 1_000);
        if (!started) {
          started = true;
          window.clearTimeout(firstFrame);
          resolve(replay);
        }
        worker.postMessage(null);
      } else {
        animation = window.requestAnimationFrame(tick);
      }
    }

    worker.onmessage = ({ data }: MessageEvent<VideoFrame | null | string>) => {
      if (isString(data) || (!data && !started)) {
        fail();
      } else if (data) {
        next = data;
        animation = window.requestAnimationFrame(tick);
      } else if (onEnd) onEnd();
      else replay();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    const removeAbort = onAbort(signal, abort);
    if (signal.aborted) abort();
    // Native playback has already been ruled out. Hand the segment buffers
    // to the worker once and keep them there for subsequent loops.
    else worker.postMessage(parts, parts);
  });
}
