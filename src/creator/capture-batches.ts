import { logDiagnostic } from "../diagnostics";
import { pcm24Scale, quantizePcm24 } from "./pcm24";
import type { dropoutLimits } from "./recording-alignment";

export type ReplayBatch = { suspect?: boolean; id: number; firstFrame: number; samples: Float32Array };

// Each merge adds only zeros. Keep spare capacity on the new view so
// long rests don't copy their entire prefix every 100 ms. A trimmed
// view no longer has this entry and cannot expose old samples.
const silenceBuffers = new WeakMap<Float32Array, { buffer?: Float32Array; zeros: number }>();

function markSilent(samples: Float32Array) {
  silenceBuffers.set(samples, { zeros: samples.length });
  return samples;
}

// The output buffer starts at zero. Leave any confirmed silent tail
// untouched, including across a partial write of a coalesced batch.
export function encodeCapture(batch: ReplayBatch, start: number, end: number, opening: boolean) {
  const from = Math.trunc((start - batch.firstFrame) * 2);
  const to = Math.trunc((end - batch.firstFrame) * 2);
  const source = batch.samples;
  const samples = new Int32Array(to - from);
  const zeros = silenceBuffers.get(source)?.zeros ?? 0;
  const last = Math.min(to, source.length - zeros);
  const input = from === 0 && last === source.length ? source : source.subarray(from, last);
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
}

function appendSilence(samples: Float32Array, count: number) {
  const length = samples.length + count;
  const previous = silenceBuffers.get(samples);
  let buffer = previous?.buffer;
  // Only appended zeros can be recreated by allocation. Preserve the
  // original sample bits, including any negative zeros.
  const prefix = samples.length - (previous?.buffer ? previous.zeros : 0);
  if (!buffer || buffer.length < length) {
    const capacity = buffer ? buffer.length + Math.ceil(buffer.length / 3) : 0;
    buffer = new Float32Array(Math.max(length, capacity));
    buffer.set(samples.subarray(0, prefix));
  }
  const joined = buffer.length === length ? buffer : buffer.subarray(0, length);
  silenceBuffers.set(joined, { buffer, zeros: length - prefix });
  return joined;
}

// Walk backwards at most one stall, skipping known zeros. The first
// nonzero frame also tells us whether the batch can merge with its neighbor.
function signalEnd(samples: Float32Array, limit: number) {
  let end = samples.length - Math.min(limit + 2, silenceBuffers.get(samples)?.zeros ?? 0);
  while (end >= 2 && end >= samples.length - limit &&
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
    const end = Math.max(0, prev.samples.length - left, signalEnd(prev.samples, left));
    if (end > 0) {
      if (end < prev.samples.length) prev.samples = prev.samples.subarray(0, end);
      return;
    }
    pending.pop();
    left -= prev.samples.length;
    frame = prev.firstFrame;
  }
}

// A shared stream can deliver exact stereo zeros without a timestamp gap.
// Ignore only abrupt, short dropouts. Keep fades, rests and the song edges.
// A stalled stream can span several 100 ms worklet batches.
export function queueCaptureBatch(
  pending: ReplayBatch[], batch: ReplayBatch, bounds: ReturnType<typeof dropoutLimits>,
) {
  const { samples, firstFrame, id } = batch;
  const limit = bounds.limit * 2;
  const minimum = Math.max(1, bounds.minimum) * 2;
  const edge = bounds.edge / pcm24Scale;
  const shoulder = bounds.shoulder * 2;
  function hasSignal(data: Float32Array, from: number, to: number) {
    const end = Math.min(data.length, to);
    for (let at = Math.max(0, from); at < end; at++)
      if (Math.abs(data[at]) >= edge) return true;
    return false;
  }
  let previous = pending.at(-1);
  let prior: Float32Array | undefined;
  let i = 0;
  while (previous && previous.firstFrame + previous.samples.length / 2 === firstFrame) {
    prior = previous.samples;
    const end = signalEnd(prior, limit);
    i = end - prior.length;
    // Check a leftover single sample too, even on a truncated batch.
    if (end > 1 || (end === 1 && prior[0] !== 0) || prior.length > limit || previous.suspect) break;
    const before = pending.at(-2);
    if (!before || before.suspect || before.firstFrame + before.samples.length / 2 !== previous.firstFrame) break;
    before.samples = appendSilence(before.samples, prior.length);
    pending.pop();
    previous = before;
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
      if (start <= 0) markSilent(samples);
      break;
    }
    if (i - start < minimum || i - start > limit) continue;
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
    pending.push({ id, firstFrame: firstFrame + start / 2, samples: markSilent(new Float32Array(i - start)), suspect: true });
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
