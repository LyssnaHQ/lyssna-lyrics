import { MAX_BPM, MIN_BPM, type TapFit, type TempoCandidate } from "./beat-tempo";

export const maximumTempoSeconds = 10 * 60;
const maximumOnsets = 4_096;
const coarseStep = 0.1;
const fineStep = 0.01;

type Onset = { at: number; strength: number };
type Fit = { bpm: number; offsetMs: number; strength: number; score: number };

const wrap = (at: number, period: number) => at - Math.floor(at / period) * period;

function findTempos(onsets: Onset[], hint?: TapFit): TempoCandidate[] {
  if (onsets.length < 8 || onsets.at(-1)!.at - onsets[0].at < 5_000) return [];
  const weighted = (onsets.length > maximumOnsets
    ? [...onsets].sort((a, b) => b.strength - a.strength).slice(0, maximumOnsets)
    : onsets).map(({ at, strength }) => ({ at: at - onsets[0].at, weight: Math.sqrt(strength) }));
  const weight = weighted.reduce((sum, hit) => sum + hit.weight, 0);

  // Coherence measures how much the onsets agree on a beat phase. The next harmonic allows for offbeats.
  function measure(bpm: number): Fit {
    const period = 60_000 / bpm;
    const turn = 2 * Math.PI / period;
    let real = 0;
    let imaginary = 0;
    let harmonicReal = 0;
    let harmonicImaginary = 0;
    for (const hit of weighted) {
      const x = Math.cos(hit.at * turn);
      const y = Math.sin(hit.at * turn);
      real += hit.weight * x;
      imaginary += hit.weight * y;
      harmonicReal += hit.weight * (x * x - y * y);
      harmonicImaginary += hit.weight * (2 * x * y);
    }
    const strength = Math.hypot(real, imaginary) / weight;
    const harmony = Math.hypot(harmonicReal, harmonicImaginary) / weight;
    // Prefer common beat rates slightly when half and double tempos fit equally well.
    const prior = hint ? 1 : 1 / (1 + 0.45 * Math.log2(bpm / 120) ** 2);
    const phase = onsets[0].at + Math.atan2(imaginary, real) / turn;
    return { bpm, offsetMs: wrap(phase, period), strength, score: (strength + 0.35 * harmony) * prior };
  }

  const tolerance = hint ? Math.min(hint.bpm * 0.02, Math.max(0.5, 3 * hint.errorBpm)) : 0;
  const minimum = hint ? Math.max(MIN_BPM, hint.bpm - tolerance) : 50;
  const maximum = hint ? Math.min(MAX_BPM, hint.bpm + tolerance) : 220;
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || maximum < minimum) return [];

  const coarse: Fit[] = [];
  for (let bpm = minimum; bpm < maximum; bpm += coarseStep) coarse.push(measure(bpm));
  coarse.push(measure(maximum));
  const peaks = coarse.filter((point, index) => point.score >= (coarse[index - 1]?.score ?? 0) &&
    point.score >= (coarse[index + 1]?.score ?? 0)).sort((a, b) => b.score - a.score);
  const refined = peaks.slice(0, 16).map(point => {
    let best = point;
    for (let delta = -coarseStep; delta <= coarseStep; delta += fineStep) {
      const bpm = Math.round((point.bpm + delta) * 100) / 100;
      if (bpm < minimum || bpm > maximum) continue;
      const candidate = measure(bpm);
      if (candidate.score > best.score) best = candidate;
    }
    return best;
  }).sort((a, b) => b.score - a.score);

  const minimumStrength = hint ? 0.1 : 0.16;
  const best = refined.find(fit => fit.strength >= minimumStrength)?.score;
  if (!best) return [];
  const result: TempoCandidate[] = [];
  for (const fit of refined) {
    if (fit.strength < minimumStrength || fit.score < best * 0.55) continue;
    const bpm = Math.round(fit.bpm * 100) / 100;
    if (result.some(candidate => Math.abs(candidate.bpm - bpm) < 0.5)) continue;
    let offsetMs = fit.offsetMs;
    if (hint?.anchorMs != null) {
      const period = 60_000 / bpm;
      const nudge = offsetMs - hint.anchorMs;
      const near = nudge - Math.round(nudge / period) * period;
      offsetMs = hint.anchorMs + (Math.abs(near) < period / 4 ? near : 0);
    }
    result.push({ bpm, offsetMs: Math.round(offsetMs), fitness: fit.score / best });
    if (result.length >= (hint ? 1 : 5)) break;
  }
  return result;
}

// Keep onset times and strengths only. Recording gaps reset the filters and the onset detector.
export function createBeatAnalyser(sampleRate: number) {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError("Invalid audio sample rate");
  const blockFrames = Math.max(1, Math.round(sampleRate / 100));
  const bassRate = 1 - Math.exp(-2 * Math.PI * 180 / sampleRate);
  const midRate = 1 - Math.exp(-2 * Math.PI * 1_500 / sampleRate);
  const onsets: Onset[] = [];
  let nextFrame = 0;
  let framesRead = 0;
  let count = 0;
  let bass = 0;
  let mid = 0;
  let bassEnergy = 0;
  let midEnergy = 0;
  let trebleEnergy = 0;
  let previousLevels: number[] | undefined;
  let previousFlux = 0;
  let earlierFlux = 0;
  let baseline = 0;
  let warmup = 3;

  function finishBlock() {
    const scale = (energy: number) => Math.log1p(80 * Math.sqrt(energy / count));
    const levels = [scale(bassEnergy), scale(midEnergy), scale(trebleEnergy)];
    const flux = previousLevels
      ? 3 * Math.max(0, levels[0] - previousLevels[0]) +
        1.5 * Math.max(0, levels[1] - previousLevels[1]) +
        Math.max(0, levels[2] - previousLevels[2])
      : 0;
    if (warmup > 0) warmup--;
    else if (previousFlux > earlierFlux && previousFlux >= flux && previousFlux > Math.max(0.025, baseline * 1.6)) {
      const curvature = earlierFlux - 2 * previousFlux + flux;
      const interpolation = curvature < 0 ? 0.5 * (earlierFlux - flux) / curvature : 0;
      const at = (nextFrame + (interpolation - 1.5) * blockFrames) / sampleRate * 1000;
      const last = onsets.at(-1);
      if (!last || at - last.at >= 45) onsets.push({ at, strength: previousFlux });
      else if (previousFlux > last.strength) onsets[onsets.length - 1] = { at, strength: previousFlux };
    }
    baseline += (flux - baseline) * 0.06;
    earlierFlux = previousFlux;
    previousFlux = flux;
    previousLevels = levels;
    count = bassEnergy = midEnergy = trebleEnergy = 0;
  }

  function add(mono: Float32Array, startFrame: number) {
    if (!Number.isInteger(startFrame) || startFrame < 0) return;
    const from = Math.max(0, nextFrame - startFrame);
    const end = Math.min(mono.length, from + maximumTempoSeconds * sampleRate - framesRead);
    if (from >= end) return;
    if (startFrame + from !== nextFrame) {
      nextFrame = startFrame + from;
      bass = mid = count = bassEnergy = midEnergy = trebleEnergy = 0;
      previousLevels = undefined;
      previousFlux = earlierFlux = baseline = 0;
      warmup = 3;
    }
    for (let index = from; index < end; index++) {
      const sample = mono[index];
      bass += (sample - bass) * bassRate;
      mid += (sample - mid) * midRate;
      bassEnergy += bass * bass;
      midEnergy += (mid - bass) ** 2;
      trebleEnergy += (sample - mid) ** 2;
      nextFrame++;
      if (++count === blockFrames) finishBlock();
    }
    framesRead += end - from;
  }

  return { add, find: (hint?: TapFit) => findTempos(onsets, hint) };
}
