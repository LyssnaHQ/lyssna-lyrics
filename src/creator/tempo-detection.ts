import { workSlice } from "./work-slice";
import type { TapFit } from "./beat-tempo";
import { emptyTempoAnalysis, maximumTempoSeconds } from "./beat-analysis";
import { logDiagnostic } from "../diagnostics";
import { createWorkerLane } from "./recorded-spectrum";

// A long tempo search must not block the editor's waveform and spectrum requests.
const analyzeTempo = createWorkerLane();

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
