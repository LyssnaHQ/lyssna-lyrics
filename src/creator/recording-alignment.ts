type FrameRange = { start: number; end: number };
export type RecordingMatch = { offset: number; correlation: number };

export const recordingSearchMs = 200;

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

  function scorer(step: number) {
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
    return (start: number) => correlate(reference, start, step, detail, sum, energy);
  }

  const coarseScore = scorer(stride);
  if (!coarseScore) return;
  const minimum = 0.8, tolerance = 0.05;
  const possible: number[] = [];
  let strongest = 0, position = 0;
  for (const range of candidates) {
    for (let start = range.start; start <= range.end; start++) {
      const score = coarseScore(start);
      if (score >= minimum - tolerance) possible.push(start);
      if (score > strongest) { strongest = score; position = start; }
    }
  }
  if (strongest < minimum) return;

  // Preserve the original single-precision comparison for competing peaks.
  for (const start of possible) {
    if (Math.abs(start - position) >= sampleRate * 0.003 && strongest - Math.fround(coarseScore(start)) < tolerance) return;
  }
  const fineScore = scorer(1);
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

// Match the audio on each side independently. A capture stall can insert
// silence, lose samples, or do both, so its length is not the clock shift.
export function shoulderOffset(samples: Float32Array, reference: Float32Array, nominal: number, radius: number, rate: number) {
  const first = Math.max(0, nominal - radius);
  const last = Math.min(reference.length - samples.length, nominal + radius);
  if (first > last) return;
  const detail = new Float64Array(samples.length);
  for (let i = 1; i < samples.length; i++) detail[i] = samples[i] - 0.85 * samples[i - 1];
  function scorer(stride: number) {
    let energy = 0;
    for (let i = 1; i < detail.length; i += stride) energy += detail[i] * detail[i];
    if (energy * stride <= detail.length * 1e-8) return;
    return (at: number) => {
      let squares = 0, product = 0;
      for (let i = 1; i < detail.length; i += stride) {
        const value = reference[at + i] - 0.85 * reference[at + i - 1];
        squares += value * value;
        product += detail[i] * value;
      }
      return squares > 0 ? product / Math.sqrt(energy * squares) : 0;
    };
  }
  const coarseScore = scorer(32);
  if (!coarseScore) return;
  // Only candidates within tolerance of the minimum acceptable score
  // can survive refinement. Usually just one frame meets that threshold.
  const minimum = 0.94, tolerance = 0.015;
  const possible: number[] = [];
  let best = 0, position = -1;
  for (let i = first; i <= last; i++) {
    const match = coarseScore(i);
    if (match >= minimum - tolerance) possible.push(i);
    if (match > best) { best = match; position = i; }
  }
  if (best < minimum) return;
  // A sustained note can give one broad peak. Refine it at full resolution
  // and reject competing peaks outside the same neighborhood.
  const coarse = position;
  const separation = Math.round(rate * .003);
  const fineScore = scorer(1);
  if (!fineScore) return;
  let fine = fineScore(position);
  for (const i of possible) {
    if (i === coarse || coarseScore(i) < best - tolerance) continue;
    const match = fineScore(i);
    if (Math.abs(i - coarse) >= separation) {
      if (match > .95) return;
    } else if (match > fine) {
      fine = match;
      position = i;
    }
  }
  if (fine < .96) return;
  return position - nominal;
}
