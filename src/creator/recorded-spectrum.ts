import { ignoreFailure } from "../ignore-failure";
import { onAbort } from "../listen";
import { workSlice } from "./work-slice";
import { startScriptWorker } from "../inline-assets";
import workerSource from "./recorded-spectrum-worker.ts?inline-script";
import { resolveRecording } from "./recording-identity";
import type { RecordedAudioRequest, RecordedAudioResponse } from "./recorded-spectrum-worker";
import type { TapFit } from "./beat-tempo";
import { emptyTempoAnalysis, maximumTempoSeconds } from "./beat-analysis";
import { logDiagnostic } from "../diagnostics";
import { LIVE_COLUMNS, LIVE_ROWS, mergeLiveTile, readLiveTiles } from "./spectrum-storage";

function createWorkerLane() {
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
          idle = window.setTimeout(() => {
            active.terminate();
            if (worker === active) worker = undefined;
          // Keep the worker warm across adjacent five-second spectrum tiles.
          }, 8_000);
        }
        if (error !== undefined) reject(error);
        else resolve(response);
      };
      const abort = () => {
        if (request.kind === "tempo") {
          if (jobs.size === 1) {
            active.terminate();
            if (worker === active) worker = undefined;
          } else active.postMessage({ id, kind: "cancel" });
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
const analyzeTempo = createWorkerLane();

export async function readRecordedSpectrumTile(uri: string, index: number, signal?: AbortSignal, columns = LIVE_COLUMNS, rows = LIVE_ROWS, voice = false) {
  const tile = (await analyzeRecordedAudio({ kind: "spectrum", uri, index, columns, rows, voice }, signal))?.tile;
  return tile && { ...tile, uri };
}

export async function readRecordedWaveform(uri: string, first: number, last: number, signal: AbortSignal) {
  return (await analyzeRecordedAudio({ kind: "waveform", uri, first, last }, signal))?.waveform;
}

export async function readCreatorSpectrumTile(uri: string, index: number, signal: AbortSignal, voice = false) {
  if (voice) return readRecordedSpectrumTile(uri, index, signal, 512, 256, true);
  const [recorded, [legacy]] = await Promise.all([
    readRecordedSpectrumTile(uri, index, signal).catch(ignoreFailure),
    readLiveTiles(uri, index, index).catch(() => []),
  ]);
  signal.throwIfAborted();
  return recorded && legacy ? mergeLiveTile(recorded, legacy) : recorded ?? legacy;
}

function mixFrames(left: Float32Array, right: Float32Array, mono: Float32Array, stride: 1 | 3 | 4, start: number, end: number) {
  // Common input rates need no variable-length inner loop. Keep stereo
  // pairs together and the initial +0 so even signed zero mixes the same.
  const pair = (i: number) => left[i] + right[i];
  let frame = start * stride;
  if (stride === 3) {
    for (let i = start; i < end; i++, frame += 3)
      mono[i] = (0 + pair(frame) + pair(frame + 1) + pair(frame + 2)) / 6;
  } else if (stride === 4) {
    for (let i = start; i < end; i++, frame += 4)
      mono[i] = (0 + pair(frame) + pair(frame + 1) + pair(frame + 2) + pair(frame + 3)) / 8;
  } else {
    for (let i = start; i < end; i++) mono[i] = (0 + pair(i)) / 2;
  }
}

export async function findCreatorTempos(uri: string, duration: number, buffer: AudioBuffer | undefined, hint: TapFit | undefined, signal: AbortSignal) {
  const started = performance.now();
  let audio: { mono: Float32Array; sampleRate: number } | undefined;
  if (buffer) {
    const stride = Math.max(1, Math.floor(buffer.sampleRate / 12_000));
    const sampleRate = buffer.sampleRate / stride;
    const mono = new Float32Array(Math.floor(Math.min(buffer.length / stride, maximumTempoSeconds * sampleRate)));
    const left = buffer.getChannelData(0);
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
    const yieldIfBusy = workSlice(2);
    for (let start = 0; start < mono.length; start += 32_768) {
      signal.throwIfAborted();
      const end = Math.min(mono.length, start + 32_768);
      if (stride === 3 || stride === 4 || stride === 1) {
        mixFrames(left, right, mono, stride, start, end);
      } else {
        let frame = start * stride;
        for (let index = start; index < end; index++) {
          let sum = 0;
          const next = frame + stride;
          for (; frame < next; frame++) sum += left[frame] + right[frame];
          mono[index] = sum / (2 * stride);
        }
      }
      const pause = yieldIfBusy();
      if (pause) await pause;
    }
    audio = { mono, sampleRate };
  }
  const analysis = (await analyzeTempo({ kind: "tempo", uri, duration, audio, hint }, signal))?.tempo ?? emptyTempoAnalysis;
  logDiagnostic?.("creator", "tempo-analysis", {
    source: buffer ? "imported" : "recorded", audioMs: analysis.audioMs, onsetCount: analysis.onsetCount,
    unreadableTiles: analysis.unreadableTiles, candidateCount: analysis.candidates.length, topBpm: analysis.candidates[0]?.bpm,
    tapHint: hint?.bpm, elapsedMs: Math.round(performance.now() - started),
  });
  return analysis;
}
