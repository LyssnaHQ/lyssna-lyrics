import SpectrumWorker from "./recorded-spectrum-worker?worker&inline";
import type { RecordedAudioRequest, RecordedAudioResponse } from "./recorded-spectrum-worker";
import { LIVE_COLUMNS, LIVE_ROWS, mergeLiveTile, readLiveTiles } from "./spectrum-storage";

const jobs = new Map<number, (response?: RecordedAudioResponse, error?: unknown) => void>();
let worker: Worker | undefined;
let idle: number | undefined;
let sequence = 0;

function startWorker() {
  const next = new SpectrumWorker();
  next.onmessage = ({ data }: MessageEvent<RecordedAudioResponse>) => {
    jobs.get(data.id)?.(data, data.error ? new Error("Could not draw recorded audio.") : undefined);
  };
  next.onerror = () => {
    worker = undefined;
    next.terminate();
    for (const finish of jobs.values()) finish(undefined, new Error("The spectrogram worker stopped."));
  };
  return next;
}

async function analyzeRecordedAudio(request: RecordedAudioRequest, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const active = worker ??= startWorker();
  window.clearTimeout(idle);
  const id = ++sequence;
  return new Promise<RecordedAudioResponse | undefined>((resolve, reject) => {
    const finish = (response?: RecordedAudioResponse, error?: unknown) => {
      signal?.removeEventListener("abort", abort);
      jobs.delete(id);
      if (!jobs.size && worker === active) {
        idle = window.setTimeout(() => {
          active.terminate();
          if (worker === active) worker = undefined;
        }, 20_000);
      }
      if (error !== undefined) reject(error);
      else resolve(response);
    };
    const abort = () => finish(undefined, signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    jobs.set(id, finish);
    try { active.postMessage({ ...request, id }); }
    catch (error) { finish(undefined, error); }
  });
}

export async function readRecordedSpectrumTile(uri: string, index: number, signal?: AbortSignal, columns = LIVE_COLUMNS, rows = LIVE_ROWS) {
  return (await analyzeRecordedAudio({ kind: "spectrum", uri, index, columns, rows }, signal))?.tile;
}

export async function readRecordedWaveform(uri: string, first: number, last: number, signal: AbortSignal) {
  return (await analyzeRecordedAudio({ kind: "waveform", uri, first, last }, signal))?.waveform;
}

export async function readCreatorSpectrumTile(uri: string, index: number, signal: AbortSignal) {
  const [recorded, [legacy]] = await Promise.all([
    readRecordedSpectrumTile(uri, index, signal).catch(() => undefined),
    readLiveTiles(uri, index, index).catch(() => []),
  ]);
  signal.throwIfAborted();
  return recorded && legacy ? mergeLiveTile(recorded, legacy) : recorded ?? legacy;
}
