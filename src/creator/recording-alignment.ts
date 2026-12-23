type FrameRange = { start: number; end: number };
export type RecordingMatch = { offset: number; correlation: number };

export const recordingSearchMs = 200;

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
    let count = 0;
    const detail = new Float32Array(incoming.length);
    // Reduce the influence of sustained notes, which can match at several different offsets.
    for (let index = 1; index < incoming.length; index += step) {
      const value = incoming[index] - 0.85 * incoming[index - 1];
      detail[index] = value;
      sum += value;
      squares += value * value;
      count++;
    }
    const energy = squares - sum * sum / count;
    if (energy < count * 1e-8) return;
    return (start: number) => {
      let referenceSum = 0;
      let referenceSquares = 0;
      let product = 0;
      for (let index = 1; index < incoming.length; index += step) {
        const value = reference[start + index] - 0.85 * reference[start + index - 1];
        referenceSum += value;
        referenceSquares += value * value;
        product += detail[index] * value;
      }
      const referenceEnergy = referenceSquares - referenceSum * referenceSum / count;
      if (referenceEnergy < count * 1e-8) return 0;
      return (product - sum * referenceSum / count) / Math.sqrt(energy * referenceEnergy);
    };
  }

  const coarseScore = scorer(stride);
  if (!coarseScore) return;
  const scores = new Float32Array(2 * radius + 1);
  let strongest = 0, position = 0;
  for (const range of candidates) {
    for (let start = range.start; start <= range.end; start++) {
      const score = coarseScore(start);
      scores[start - nominalStart + radius] = score;
      if (score > strongest) { strongest = score; position = start; }
    }
  }
  if (strongest < 0.8) return;

  const peak = position - nominalStart + radius;
  for (let i = 0; i < scores.length; i++) {
    if (Math.abs(i - peak) >= sampleRate * 0.003 && strongest - scores[i] < 0.05) return;
  }
  const fineScore = scorer(1);
  const range = candidates.find(({ start, end }) => position >= start && position <= end);
  if (!fineScore || !range) return;
  let best = { start: position, correlation: fineScore(position) };
  for (let start = Math.max(range.start, position - 1); start <= Math.min(range.end, position + 1); start++) {
    const correlation = fineScore(start);
    if (correlation > best.correlation) best = { start, correlation };
  }
  if (best.correlation >= 0.87) return { offset: best.start - nominalStart, correlation: Math.min(1, best.correlation) };
}
