import { within } from "../request-timeout";
import type { ReplayBatch } from "./capture-batches";

// Track capture stops immediately. Give the render thread time to transfer
// its last partial packet and anything already in the message queue.
export async function drainCapture(port: MessagePort, view: Window, cutoff: number, receive: (batch: ReplayBatch) => void) {
  try {
    await within(new Promise<void>(resolve => {
      port.onmessage = ({ data }: MessageEvent<ReplayBatch | { closed: number } | { drained: true }>) => {
        if ("drained" in data) resolve();
        else if ("samples" in data && data.firstFrame < cutoff) {
          const remaining = (cutoff - data.firstFrame) * 2;
          if (data.samples.length > remaining) data.samples = data.samples.subarray(0, remaining);
          receive(data);
        }
      };
      port.postMessage({ drain: true });
    }), 200, view);
  } finally {
    port.onmessage = null;
  }
}
