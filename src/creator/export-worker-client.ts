import { onAbort } from "../listen";
import { startScriptWorker } from "../inline-assets";
import exportSource from "./stored-export-worker.ts?module-worker";
import type { ExportRequest } from "./stored-export-worker";

// Requests are sequential so a large playlist never queues multiple decoded songs.
export class WorkerFailure extends Error {}
export function createExportWorker(signal: AbortSignal) {
  let active: Worker | undefined;

  async function request<T>(data: ExportRequest): Promise<T> {
    signal.throwIfAborted();
    // Cover downloads and skipped recordings never need to start a worker.
    if (!active) {
      try {
        active = startScriptWorker(exportSource);
      } catch (error) {
        signal.throwIfAborted();
        throw new WorkerFailure("Could not start the export worker.", { cause: error });
      }
    }
    const worker = active;
    let removeAbort: (() => void) | undefined;
    try {
      signal.throwIfAborted();
      return await new Promise<T>((resolve, reject) => {
        removeAbort = onAbort(signal, () => reject(signal.reason));
        worker.onerror = () => reject(new WorkerFailure("Export worker stopped."));
        worker.onmessageerror = () => reject(new WorkerFailure("Could not read the export result."));
        worker.onmessage = event => event.data.error ? reject(new Error(event.data.error)) : resolve(event.data.value);
        worker.postMessage(data);
      });
    } finally {
      removeAbort?.();
      worker.onerror = worker.onmessageerror = worker.onmessage = null;
    }
  }

  return { request, terminate: () => active?.terminate() };
}

export type ExportWorker = ReturnType<typeof createExportWorker>;
