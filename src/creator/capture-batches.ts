import { logDiagnostic } from "../diagnostics";
import { pcm24Scale } from "./pcm24";
import type { dropoutLimits } from "./recording-alignment";

export type ReplayBatch = { suspect?: boolean; id: number; firstFrame: number; samples: Float32Array };

function silent(samples: Float32Array) {
  for (let i = 0; i < samples.length; i++) {
    if (samples[i] !== 0) return false;
  }
  return true;
}

// Each merge adds only zeros. Keep spare capacity on the new view so
// long rests don't copy their entire prefix every 100 ms. A trimmed
// view no longer has this entry and cannot expose old samples.
const silenceBuffers = new WeakMap<Float32Array, { buffer: Float32Array; zeros: number }>();

function appendSilence(samples: Float32Array, count: number) {
  const length = samples.length + count;
  const previous = silenceBuffers.get(samples);
  let buffer = previous?.buffer;
  if (!buffer || buffer.length < length) {
    const capacity = buffer ? buffer.length + Math.ceil(buffer.length / 3) : 0;
    buffer = new Float32Array(Math.max(length, capacity));
    buffer.set(samples);
  }
  const joined = buffer.length === length ? buffer : buffer.subarray(0, length);
  silenceBuffers.set(joined, { buffer, zeros: count + (previous?.zeros ?? 0) });
  return joined;
}

// A shared stream can deliver exact stereo zeros without a timestamp gap.
// Ignore only abrupt, short dropouts. Keep fades, rests and the song edges.
// A stalled stream can span several 100 ms worklet batches.
export function queueCaptureBatch(
  pending: ReplayBatch[], batch: ReplayBatch, bounds: ReturnType<typeof dropoutLimits>,
) {
  const { samples, firstFrame, id } = batch;
  let previous = pending.at(-1);
  // Coalesce only trailing silent blocks, retaining the signal just before
  // the stall so the same boundary checks apply across worklet messages.
  while (previous && !previous.suspect && previous.samples.length <= bounds.limit * 2 &&
      previous.firstFrame + previous.samples.length / 2 === firstFrame &&
      silent(previous.samples)) {
    const before = pending.at(-2);
    if (!before || before.suspect || before.firstFrame + before.samples.length / 2 !== previous.firstFrame) break;
    before.samples = appendSilence(before.samples, previous.samples.length);
    pending.pop();
    previous = before;
  }
  const prior = previous && previous.firstFrame + previous.samples.length / 2 === firstFrame
    ? previous.samples : undefined;
  const limit = bounds.limit * 2;
  const minimum = bounds.minimum * 2;
  const edge = bounds.edge / pcm24Scale;
  const shoulder = bounds.shoulder * 2;
  function hasSignal(data: Float32Array, from: number, to: number) {
    const end = Math.min(data.length, to);
    for (let at = Math.max(0, from); at < end; at++)
      if (Math.abs(data[at]) >= edge) return true;
    return false;
  }
  let keep = 0;
  let detected = false;
  let i = 0;
  if (prior) {
    // Those samples started as zero-filled storage. Resume the backward
    // scan immediately before them, up to the original dropout limit.
    const zeros = silenceBuffers.get(prior)?.zeros;
    if (zeros) i = -Math.min(limit + 2, zeros);
    while (i > -prior.length && i >= -limit &&
      prior[prior.length + i - 2] === 0 && prior[prior.length + i - 1] === 0) i -= 2;
  }
  while (i < samples.length) {
    if (i >= 0 && (samples[i] !== 0 || samples[i + 1] !== 0)) { i += 2; continue; }
    const start = i;
    i = Math.max(i, 0);
    while (i < samples.length && samples[i] === 0 && samples[i + 1] === 0) i += 2;
    if (i === samples.length || i - start < minimum || i - start > limit) continue;
    // Stream stalls can span partial render blocks after buffering or resampling.
    const frames = (i - start) / 2;
    const signalBefore = hasSignal(samples, start - shoulder, start) ||
      (prior && start < shoulder && hasSignal(prior, prior.length + start - shoulder, prior.length + start));
    if (!signalBefore || !hasSignal(samples, i, i + shoulder)) continue;

    // Split the batch without moving later samples. The hole remains eligible
    // for Skip to missing and prevents sealing the affected recording.
    if (start < 0 && previous) previous.samples = previous.samples.subarray(0, start);
    if (start > keep) pending.push({ id, firstFrame: firstFrame + keep / 2, samples: samples.subarray(keep, start) });
    // Keep the exact extent for a second, independently aligned pass.
    // A repeated musical rest can then be distinguished from another stall.
    pending.push({ id, firstFrame: firstFrame + start / 2, samples: new Float32Array(i - start), suspect: true });
    keep = i;
    detected = true;
    logDiagnostic?.("creator", "capture-zero-gap", {
      firstFrame: firstFrame + start / 2, frames, sampleRate: bounds.sampleRate,
    });
  }
  if (!keep) pending.push(batch);
  else pending.push({ id, firstFrame: firstFrame + keep / 2, samples: samples.subarray(keep) });
  return detected;
}
