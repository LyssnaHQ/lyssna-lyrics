import { onAbort } from "../listen";
import { startScriptWorker } from "../inline-assets";
import workerSource from "./recorded-spectrum-worker.ts?inline-script";
import { resolveRecording } from "./recording-identity";
import type { RecordedAudioRequest, RecordedAudioResponse } from "./recorded-spectrum-worker";
import { LIVE_COLUMNS, LIVE_ROWS } from "./spectrum-storage";

export function createWorkerLane() {
  const jobs = new Map<number, (response?: RecordedAudioResponse, error?: unknown) => void>();
  let worker: Worker | undefined;
  let idle: number | undefined;
  let sequence = 0;

  function startWorker() {
    const next = startScriptWorker(workerSource, "classic");
    next.onmessage = ({ data }: MessageEvent<RecordedAudioResponse>) => {
      jobs.get(data.id)?.(data, data.error ? new Error("Could not analyze audio.") : undefined);
    };
    next.onerror = next.onmessageerror = () => {
      if (worker !== next) return;
      worker = undefined;
      next.terminate();
      for (const finish of jobs.values()) finish(undefined, new Error("The audio analysis worker stopped."));
    };
    return next;
  }

  return async (request: RecordedAudioRequest, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const uri = request.kind === "tempo" && request.audio ? request.uri : await resolveRecording(request.uri);
    signal?.throwIfAborted();
    const active = worker ??= startWorker();
    window.clearTimeout(idle);
    const id = ++sequence;
    return new Promise<RecordedAudioResponse | undefined>((resolve, reject) => {
      const finish = (response?: RecordedAudioResponse, error?: unknown) => {
        removeAbort();
        jobs.delete(id);
        if (!jobs.size && worker === active) {
          // Keep the worker warm across adjacent five-second spectrum tiles.
          idle = window.setTimeout(() => {
            active.terminate();
            if (worker === active) worker = undefined;
          }, 8_000);
        }
        if (error !== undefined) reject(error);
        else resolve(response);
      };
      const abort = () => {
        if (request.kind === "tempo" && jobs.size === 1) {
          active.terminate();
          if (worker === active) worker = undefined;
        } else {
          try { active.postMessage({ id, kind: "cancel" }); }
          catch { /* The worker may already have stopped. */ }
        }
        finish(undefined, signal?.reason);
      };
      const removeAbort = onAbort(signal, abort);
      jobs.set(id, finish);
      try { active.postMessage({ ...request, uri, id }, request.kind === "tempo" && request.audio ? [request.audio.mono.buffer] : []); }
      catch (error) { finish(undefined, error); }
    });
  };
}

const analyzeRecordedAudio = createWorkerLane();

export async function readRecordedSpectrumTile(uri: string, index: number, signal?: AbortSignal, columns = LIVE_COLUMNS, rows = LIVE_ROWS, voice = false) {
  const tile = (await analyzeRecordedAudio({ kind: "spectrum", uri, index, columns, rows, voice }, signal))?.tile;
  return tile && { ...tile, uri };
}

export async function readRecordedWaveform(uri: string, first: number, last: number, signal: AbortSignal) {
  return (await analyzeRecordedAudio({ kind: "waveform", uri, first, last }, signal))?.waveform;
}
