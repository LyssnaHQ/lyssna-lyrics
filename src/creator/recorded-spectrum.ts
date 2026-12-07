import SpectrumWorker from "./recorded-spectrum-worker?worker&inline";
import type { SpectrumRequest, SpectrumResponse } from "./recorded-spectrum-worker";
import { LIVE_COLUMNS, LIVE_ROWS, mergeLiveTile, readLiveTiles, type LiveTile } from "./spectrum-storage";

const jobs = new Map<number, (tile?: LiveTile, error?: unknown) => void>();
let worker: Worker | undefined;
let idle: number | undefined;
let sequence = 0;

function startWorker() {
  const next = new SpectrumWorker();
  next.onmessage = ({ data }: MessageEvent<SpectrumResponse>) => {
    jobs.get(data.id)?.(data.tile, data.error ? new Error("Could not draw recorded audio.") : undefined);
  };
  next.onerror = () => {
    worker = undefined;
    next.terminate();
    for (const finish of jobs.values()) finish(undefined, new Error("The spectrogram worker stopped."));
  };
  return next;
}

export async function readRecordedSpectrumTile(uri: string, index: number, signal?: AbortSignal, columns = LIVE_COLUMNS, rows = LIVE_ROWS) {
  signal?.throwIfAborted();
  const active = worker ??= startWorker();
  window.clearTimeout(idle);
  const id = ++sequence;
  return new Promise<LiveTile | undefined>((resolve, reject) => {
    const finish = (tile?: LiveTile, error?: unknown) => {
      signal?.removeEventListener("abort", abort);
      jobs.delete(id);
      if (!jobs.size && worker === active) {
        idle = window.setTimeout(() => {
          active.terminate();
          if (worker === active) worker = undefined;
        }, 20_000);
      }
      if (error !== undefined) reject(error);
      else resolve(tile);
    };
    const abort = () => finish(undefined, signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    jobs.set(id, finish);
    try { active.postMessage({ id, uri, index, columns, rows } satisfies SpectrumRequest); }
    catch (error) { finish(undefined, error); }
  });
}

export async function readCreatorSpectrumTile(uri: string, index: number, signal: AbortSignal) {
  const [recorded, [legacy]] = await Promise.all([
    readRecordedSpectrumTile(uri, index, signal).catch(() => undefined),
    readLiveTiles(uri, index, index).catch(() => []),
  ]);
  signal.throwIfAborted();
  return recorded && legacy ? mergeLiveTile(recorded, legacy) : recorded ?? legacy;
}
