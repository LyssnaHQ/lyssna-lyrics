import { hiddenBuildAsset } from "../hidden-builds";
import { startScriptWorker } from "../inline-assets";
import workerSource from "./romanization-worker.ts?inline-script";
import type { Word } from "./types";

export type ReadingMessage = { id: number; request: string; root?: string; supplied?: boolean };
type RomanizedWord = Pick<Word, "text" | "start_ms" | "end_ms"> & { from: number | null; estimated: boolean };
type RomanizedLine = { text: string; words: RomanizedWord[] } | null;
export type ReadingRequest = {
  lines: { text: string; romanization: string; words: Word[]; romanization_words?: Word[] }[];
  options: { romaji_as_written: boolean };
};

const pending = new Map<number, (lines: RomanizedLine[] | null) => void>();
let worker: Worker | undefined;
let timeout: ReturnType<typeof setTimeout> | undefined;
let requestId = 0;

function closeWorker() {
  worker?.terminate();
  worker = undefined;
  clearTimeout(timeout);
  for (const complete of pending.values()) complete(null);
  pending.clear();
}

const privateEngine = !!import.meta.env.LYSSNA_PRIVATE_ENGINE;

export function requestReadings(request: ReadingRequest): Promise<RomanizedLine[] | null> {
  return new Promise(resolve => {
    try {
      const starting = !worker;
      if (!worker) {
        worker = startScriptWorker(workerSource, "classic");
        worker.onmessage = ({ data }: MessageEvent<{ id: number; lines: string | null }>) => {
          const complete = pending.get(data.id);
          if (!complete) return;
          if (!data.lines) return closeWorker();
          try {
            complete(JSON.parse(data.lines));
          } catch {
            return closeWorker();
          }
          pending.delete(data.id);
          if (!pending.size) {
            clearTimeout(timeout);
            // Finished readings are cached independently of the WASM dictionary.
            timeout = setTimeout(closeWorker, 20_000);
          }
        };
        worker.onerror = closeWorker;
        worker.onmessageerror = closeWorker;
      }
      const id = ++requestId;
      pending.set(id, resolve);
      clearTimeout(timeout);
      // Four public mirrors. Split builds may request two dictionary
      // downloads before fallback. Allow 20 seconds each plus startup.
      timeout = setTimeout(closeWorker, privateEngine ? 130_000 : 90_000);
      // The WASM interface uses JSON. Pass it through the worker boundary
      // without structured-cloning every timed word in both directions.
      const message: ReadingMessage = { id, request: JSON.stringify(request) };
      if (privateEngine) {
        if (starting) message.root = hiddenBuildAsset("");
        // Match Rust's two cases where no dictionary is needed.
        message.supplied = request.lines.every(line => line.romanization_words?.length)
          || request.lines.every(line => /\P{White_Space}/u.test(line.romanization));
      }
      worker.postMessage(message);
    } catch {
      closeWorker();
      resolve(null);
    }
  });
}
