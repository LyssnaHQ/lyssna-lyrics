type FrameRange = { start: number; end: number };
export type RecordingMatch = { offset: number; correlation: number };
// Both ordinary and wide replays can produce evidence worth confirming.
export type GapRecovery = {
  // Omit for an ordinary two-sided check. Only wide surveys extend the search.
  reachMs?: number;
  confirmSeekMs?: number;
  // Shared only by the retry and the capture windows for that seek.
  target?: {
    startMs: number; endMs: number; seekMs: number;
    checked?: { startMs: number; endMs: number; needsSecondPass: boolean; openingMute: boolean; unmatched: boolean };
  };
};

export const recordingSearchMs = 200;
export const recordingProbeMs = 70;
export const seekSettlingMs = 160;
export const minimumShoulderMs = 8;
export const defaultBlockFrames = 128;
export const preferredBlockFrames = 64;
export const maxBlockGap = (rate: number) => rate * 2;

export function dropoutLimits(rate: number, blockFrames = defaultBlockFrames) {
  return {
    sampleRate: rate, minimum: blockFrames, blockLimit: maxBlockGap(rate),
    limit: Math.round(rate * recordingSearchMs / 1000),
    shoulder: Math.round(rate * .001), edge: 4096,
  };
}

type Probe = {
  count: number;
  single: (start: number) => number;
  score: (values: Float64Array, at: number) => number;
};

// Adjacent probes one stride apart share every filtered value but one.
// Walk starts by phase, keeping only one narrow strip of the reference.
// Visit all phases so even one-frame offsets and ties remain visible.
function scanOffsets(
  reference: Float32Array, ranges: FrameRange[], stride: number,
  probe: Probe, minimum: number, tolerance: number,
) {
  const { count, score } = probe;
  let width = 0;
  for (const range of ranges) width = Math.max(width, range.end - range.start);
  // For a very short search there is little overlap to exploit.
  const values = width < stride * 5 ? undefined : new Float64Array(count + Math.floor(width / stride));
  const possible: number[] = [];
  let position = 0, best = 0;
  for (const { start, end } of ranges) {
    if (!values) {
      for (let at = start; at <= end; at++) {
        const match = probe.single(at);
        if (match >= minimum - tolerance) possible.push(at);
        if (match > best) { best = match; position = at; }
      }
      continue;
    }
    // Keep the earliest offset within the first winning range on ties.
    let localPosition = start, localBest = best;
    for (let first = start; first < start + stride && first <= end; first++) {
      const last = Math.floor((end - first) / stride);
      for (let i = 0, at = first + 1; i < last + count; i++, at += stride)
        values[i] = reference[at] - 0.85 * reference[at - 1];
      for (let i = 0; i <= last; i++) {
        const match = score(values, i);
        if (!(match >= minimum - tolerance)) continue;
        const at = first + i * stride;
        possible.push(at);
        if (match > localBest || (match === localBest && at < localPosition)) {
          localBest = match;
          localPosition = at;
        }
      }
    }
    if (localBest > best) { best = localBest; position = localPosition; }
  }
  if (best >= minimum) return { position, best, possible };
}

function correlate(samples: Float32Array, start: number, step: number, probe: Float32Array, sum: number, energy: number) {
  const count = probe.length;
  let referenceSum = 0;
  let referenceSquares = 0;
  let product = 0;
  for (let i = 0, index = start + 1; i < probe.length; i++, index += step) {
    const value = samples[index] - 0.85 * samples[index - 1];
    referenceSum += value;
    referenceSquares += value * value;
    product += probe[i] * value;
  }
  const referenceEnergy = referenceSquares - referenceSum * referenceSum / count;
  if (referenceEnergy < count * 1e-8) return 0;
  return (product - sum * referenceSum / count) / Math.sqrt(energy * referenceEnergy);
}

export function matchRecordingSamples(incoming: Float32Array, reference: Float32Array,
  nominalStart: number, ranges: FrameRange[], sampleRate: number): RecordingMatch | undefined {
  if (incoming.length < sampleRate * 0.05) return;
  const radius = Math.round(sampleRate * recordingSearchMs / 1000);
  // Thin the probe, never the possible start positions. Even a one-frame
  // offset can hide the correct match on a sharp transient.
  const stride = Math.max(1, Math.round(sampleRate / 1500));
  const candidates = ranges.flatMap(({ start, end }) => {
    const first = Math.max(start, nominalStart - radius);
    const last = Math.min(end - incoming.length, nominalStart + radius);
    return last >= first ? [{ start: first, end: last }] : [];
  });
  if (!candidates.length) return;

  // Keep the inner loops branch-free. Single offsets read the original
  // audio directly. Overlapping windows use the filtered samples.
  function scorer(step: number): Probe | undefined {
    let sum = 0;
    let squares = 0;
    const detail = new Float32Array(Math.ceil((incoming.length - 1) / step));
    const count = detail.length;
    // Reduce the influence of sustained notes, which can match at several different offsets.
    for (let i = 0, index = 1; i < detail.length; i++, index += step) {
      const value = incoming[index] - 0.85 * incoming[index - 1];
      detail[i] = value;
      sum += value;
      squares += value * value;
    }
    const energy = squares - sum * sum / count;
    if (energy < count * 1e-8) return;
    return {
      count,
      single: (start: number) => correlate(reference, start, step, detail, sum, energy),
      score(values: Float64Array, at: number) {
        let total = 0, squares = 0, product = 0;
        for (let i = 0; i < count; i++) {
          const value = values[at + i];
          total += value;
          squares += value * value;
          product += detail[i] * value;
        }
        const power = squares - total * total / count;
        return power < count * 1e-8 ? 0 : (product - sum * total / count) / Math.sqrt(energy * power);
      },
    };
  }

  const coarse = scorer(stride);
  if (!coarse) return;
  const tolerance = 0.05;
  const peak = scanOffsets(reference, candidates, stride, coarse, 0.8, tolerance);
  if (!peak) return;
  const { position, best: strongest, possible } = peak;

  // Preserve the original single-precision comparison for competing peaks.
  for (const start of possible) {
    if (Math.abs(start - position) >= sampleRate * 0.003 && strongest - Math.fround(coarse.single(start)) < tolerance) return;
  }
  const fineScore = scorer(1)?.single;
  const range = candidates.find(({ start, end }) => position >= start && position <= end);
  if (!fineScore || !range) return;
  let best = { start: position, correlation: fineScore(position) };
  for (let start = Math.max(range.start, position - 1); start <= Math.min(range.end, position + 1); start++) {
    if (start === position) continue;
    const correlation = fineScore(start);
    if (correlation > best.correlation) best = { start, correlation };
  }
  if (best.correlation >= 0.87) return { offset: best.start - nominalStart, correlation: Math.min(1, best.correlation) };
}

// No choice for the other samples can cancel a poor fit here.
// Even at the best gain, this block alone must leave less squared
// error than the weakest competing peak permits. Recompute survivors
// in the original order to keep the same ties at full precision.
function energyBlock(detail: Float64Array, energy: number, floor: number) {
  const width = Math.ceil(detail.length / 6);
  let first = 0, largest = 0;
  for (let start = 0; start < detail.length; start += width) {
    let total = 0;
    const end = Math.min(start + width, detail.length);
    for (let i = start; i < end; i++) total += detail[i] * detail[i];
    if (total > largest) { first = start; largest = total; }
  }
  // Leave room for floating point rounding at the acceptance boundary.
  const required = largest - energy * (1 - floor * floor + 1e-9);
  return { first, end: Math.min(first + width, detail.length), required };
}

// Match the audio on each side independently. A capture stall can insert
// silence, lose samples, or do both, so its length is not the clock shift.
export function shoulderOffset(samples: Float32Array, reference: Float32Array, nominal: number, radius: number, rate: number) {
  const first = Math.max(0, nominal - radius);
  const last = Math.min(reference.length - samples.length, nominal + radius);
  if (first > last) return;
  const minimum = 0.94;
  const tolerance = 0.015;
  function scorer(stride: number): Probe | undefined {
    const detail = new Float64Array(Math.ceil((samples.length - 1) / stride));
    let energy = 0;
    for (let i = 0, at = 1; i < detail.length; i++, at += stride) {
      const value = samples[at] - 0.85 * samples[at - 1];
      energy += value * value;
      detail[i] = value;
    }
    if (energy * stride <= samples.length * 1e-8) return;
    const block = energyBlock(detail, energy, minimum - tolerance);
    return {
      count: detail.length,
      single(at: number) {
        let squares = 0, product = 0;
        for (let i = 0, index = at + 1; i < detail.length; i++, index += stride) {
          const value = reference[index] - 0.85 * reference[index - 1];
          squares += value * value;
          product += detail[i] * value;
        }
        return squares > 0 ? product / Math.sqrt(energy * squares) : 0;
      },
      score(values: Float64Array, at: number) {
        let squares = 0, product = 0;
        for (let i = block.first; i < block.end; i++) {
          const value = values[at + i];
          squares += value * value;
          product += detail[i] * value;
        }
        if (product <= 0 || product * product < block.required * squares) return 0;
        squares = product = 0;
        for (let i = 0; i < detail.length; i++) {
          const value = values[at + i];
          squares += value * value;
          product += detail[i] * value;
        }
        return squares > 0 ? product / Math.sqrt(energy * squares) : 0;
      },
    };
  }
  const probe = scorer(32);
  if (!probe) return;
  const peak = scanOffsets(reference, [{ start: first, end: last }], 32, probe, minimum, tolerance);
  if (!peak) return;
  const { best, possible } = peak;
  let position = peak.position;
  // A sustained note can give one broad peak. Refine it at full resolution
  // and reject competing peaks outside the same neighborhood.
  const coarse = position;
  const separation = Math.round(rate * .003);
  const fineScore = scorer(1)?.single;
  if (!fineScore) return;
  let fine = fineScore(position);
  for (const i of possible) {
    if (i === coarse || probe.single(i) < best - tolerance) continue;
    const match = fineScore(i);
    if (Math.abs(i - coarse) >= separation) {
      if (match > .95) return;
    } else if (match > fine || (match === fine && position !== coarse && i < position)) {
      fine = match;
      position = i;
    }
  }
  if (fine < .96) return;
  return position - nominal;
}
