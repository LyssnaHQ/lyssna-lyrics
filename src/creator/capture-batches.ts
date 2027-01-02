import { logDiagnostic } from "../diagnostics";
import { pcm24Scale, quantizePcm24 } from "./pcm24";
import type { dropoutLimits } from "./recording-alignment";

export type DropoutBounds = ReturnType<typeof dropoutLimits>;
export type ReplayBatch = {
  id: number; firstFrame: number; samples: Float32Array;
  silent?: boolean; suspect?: boolean; holdFrom?: number;
};

export function createCaptureEncoder(rate: number) {
  const size = Math.round(rate / 10) * 2;
  let silence: Int32Array | undefined;
  return function encodeCapture(batch: ReplayBatch, start: number, end: number, opening: boolean) {
    const from = Math.trunc((start - batch.firstFrame) * 2);
    const to = Math.trunc((end - batch.firstFrame) * 2);
    const source = batch.samples;
    if (batch.silent) {
      // Replay packets read the PCM without mutating or transferring it.
      // Reuse one ordinary 100 ms zero buffer for this capture session.
      const samples = to - from === size ? silence ??= new Int32Array(size) : new Int32Array(to - from);
      return { samples, clipped: false, audible: -1 };
    }
    const samples = new Int32Array(to - from);
    const input = from === 0 && to === source.length ? source : source.subarray(from, to);
    let peak = 0;
    for (let i = 0; i < input.length; i++) {
      const value = input[i];
      // Measure before clamping. A NaN must not hide a clipped sample.
      const level = Math.abs(value);
      if (level > peak) peak = level;
      samples[i] = quantizePcm24(value);
    }
    let audible = -1;
    if (opening) {
      for (let i = 0; i < input.length; i++) {
        if (Math.abs(samples[i]) >= 512) { audible = i; break; }
      }
    }
    return { samples, clipped: peak > 1, audible };
  };
}

export function signalEnd({ samples, silent }: ReplayBatch, limit: number, end = samples.length) {
  if (silent) return 0;
  const from = end - limit;
  while (end >= 2 && end >= from &&
    samples[end - 2] === 0 && samples[end - 1] === 0) end -= 2;
  return end;
}

// The track event can arrive a few render blocks after the first zeros.
// Remove only digital silence contiguous with this known interruption.
export function trimMuteStart(pending: ReplayBatch[], frame: number, limit: number) {
  let left = limit * 2;
  while (left > 0) {
    const prev = pending.at(-1);
    if (!prev || prev.suspect || prev.firstFrame + prev.samples.length / 2 !== frame) return;
    const end = Math.max(0, prev.samples.length - left, signalEnd(prev, left));
    if (end > 0) {
      if (end < prev.samples.length) prev.samples = prev.samples.subarray(0, end);
      return;
    }
    pending.pop();
    left -= prev.samples.length;
    frame = prev.firstFrame;
  }
}

export function hasSignal(data: Float32Array, from: number, to: number, edge: number) {
  const end = Math.min(data.length, to);
  for (let at = Math.max(0, from); at < end; at++)
    if (Math.abs(data[at]) >= edge) return true;
  return false;
}

// A shared stream can deliver exact stereo zeros without a timestamp gap.
// Require abrupt edges and either a short gap or whole render blocks.
export function queueCaptureBatch(
  pending: ReplayBatch[], batch: ReplayBatch, bounds: DropoutBounds,
) {
  const { samples, firstFrame, id } = batch;
  const limit = bounds.blockLimit * 2;
  const minimum = bounds.minimum * 2;
  const edge = bounds.edge / pcm24Scale;
  const shoulder = bounds.shoulder * 2;
  // Keep the incoming buffers intact. Only walk earlier packets while
  // the same uninterrupted run of digital silence crosses a boundary.
  let index = pending.length;
  let prior: ReplayBatch | undefined;
  let priorEnd = 0;
  let i = 0;
  while (index > 0) {
    const prev = pending[--index];
    if (prev.suspect || prev.firstFrame + prev.samples.length / 2 !== firstFrame + i / 2) break;
    prior = prev;
    priorEnd = signalEnd(prev, limit + i);
    i += priorEnd - prev.samples.length;
    if (priorEnd || -i > limit) break;
  }
  let keep = 0;
  let detected = false;
  while (i < samples.length) {
    let start = i;
    if (i >= 0) {
      // Every qualifying stall contains a probe. The next batch checks
      // shorter trailing runs by scanning back into this one.
      i += minimum - 2;
      while (i < samples.length && (samples[i] !== 0 || samples[i + 1] !== 0)) i += minimum;
      if (i >= samples.length) break;
      start = i;
      while (start > 0 && samples[start - 2] === 0 && samples[start - 1] === 0) start -= 2;
      i += 2;
    } else i = 0;
    while (i < samples.length && samples[i] === 0 && samples[i + 1] === 0) i += 2;
    if (i === samples.length) {
      if (start <= 0) {
        // Hold a possible interruption through the next packet. Release
        // ordinary silence through the same queue as normal audio.
        batch.silent = true;
        const from = firstFrame + start / 2;
        if (i - start <= limit && from % bounds.minimum === 0 &&
            prior && hasSignal(prior.samples, priorEnd - shoulder, priorEnd, edge)) batch.holdFrom = from;
      }
      break;
    }
    if (i - start < minimum || i - start > limit) continue;
    const frames = (i - start) / 2;
    // A longer rest can be intentional. Only treat it as a possible
    // stall if both edges coincide with whole audio render blocks.
    if (frames > bounds.limit && (frames % bounds.minimum || (firstFrame + start / 2) % bounds.minimum)) continue;
    const signalBefore = hasSignal(samples, start - shoulder, start, edge) ||
      (prior && start < shoulder && hasSignal(prior.samples, priorEnd + Math.max(0, start) - shoulder, priorEnd, edge));
    if (!signalBefore || !hasSignal(samples, i, i + shoulder, edge)) continue;

    // Split the batch without moving later samples. The hole remains eligible
    // for Skip to missing and prevents sealing the affected recording.
    if (start < 0 && prior) {
      pending.length = index + 1;
      prior.samples = prior.samples.subarray(0, priorEnd);
    }
    if (start > keep) pending.push({ id, firstFrame: firstFrame + keep / 2, samples: samples.subarray(keep, start) });
    // Keep the exact extent for a second, independently aligned pass.
    // A repeated musical rest can then be distinguished from another stall.
    const zeros = start < 0 ? new Float32Array(i - start) : samples.subarray(start, i);
    pending.push({ id, firstFrame: firstFrame + start / 2, samples: zeros, silent: true, suspect: true });
    keep = i;
    detected = true;
    logDiagnostic?.("creator", "capture-zero-gap", {
      pass: id, firstFrame: firstFrame + start / 2, frames, sampleRate: bounds.sampleRate,
    });
  }
  if (!keep) pending.push(batch);
  else pending.push({ id, firstFrame: firstFrame + keep / 2, samples: samples.subarray(keep) });
  return detected;
}
