import { MAX_BPM, MIN_BPM, type TapFit, type TempoCandidate } from "./beat-tempo";
import { createSweep, searchTempoGrid, type Fit, type Score } from "./tempo-search";

export const maximumTempoSeconds = 10 * 60;
export const minimumTempoMs = 5_000;
const maximumOnsets = 4_096;
const tempoWindowMs = 12_000;

type Onset = { at: number; strength: number };
type WeightedHit = { at: number; weight: number };

export type TempoAnalysis = {
  candidates: TempoCandidate[];
  audioMs: number;
  onsetCount: number;
  unreadableTiles?: number;
};
export const emptyTempoAnalysis: TempoAnalysis = { candidates: [], audioMs: 0, onsetCount: 0 };

const wrap = (at: number, period: number) => at - Math.floor(at / period) * period;

function tempoWindows(hits: WeightedHit[]) {
  // Onsets arrive in time order, including after the strength cutoff.
  // Keep only windows with enough hits spread over at least four seconds.
  const windows = [];
  let first = 0;
  while (first < hits.length) {
    const start = hits[first].at;
    const index = Math.floor(start / tempoWindowMs);
    let end = first + 1;
    while (end < hits.length && Math.floor(hits[end].at / tempoWindowMs) === index) end++;
    if (end - first >= 6 && hits[end - 1].at - start >= 4_000) windows.push(hits.slice(first, end));
    first = end;
  }
  if (!windows.length) windows.push(hits);
  return windows.map(hits => {
    let weight = 0, noise = 0;
    for (const hit of hits) {
      weight += hit.weight;
      noise += hit.weight ** 2;
    }
    return { hits, weight, noise };
  });
}

function findTempos(onsets: Onset[], hint?: TapFit): TempoCandidate[] {
  if (onsets.length < 8 || onsets.at(-1)!.at - onsets[0].at < minimumTempoMs) return [];
  const weighted = (onsets.length > maximumOnsets
    ? [...onsets].sort((a, b) => b.strength - a.strength).slice(0, maximumOnsets).sort((a, b) => a.at - b.at)
    : onsets).map(({ at, strength }) => ({ at: at - onsets[0].at, weight: Math.sqrt(strength) }));
  const windows = tempoWindows(weighted);
  const weight = windows.reduce((sum, window) => sum + window.weight, 0);
  const noise = windows.reduce((sum, window) => sum + window.noise, 0);
  const maxPower = windows.reduce((sum, window) => sum + window.weight ** 2, 0) - noise;
  const randomVariation = Math.hypot(...windows.map(window => window.noise));

  const score: Score = (bpm, global, strength, harmonicPower) => {
    const harmony = Math.sqrt(Math.max(0, harmonicPower - noise) / maxPower);
    // Prefer common beat rates slightly when half and double tempos fit equally well.
    const prior = hint ? 1 : 1 / (1 + 0.45 * Math.log2(bpm / 120) ** 2);
    return (0.75 * strength + 0.25 * global + 0.35 * harmony) * prior;
  };

  // A song can keep the same tempo across edits, recording gaps or a change of phase.
  // Sum the coherence of short windows and remove the energy expected from unrelated onsets.
  function measure(bpm: number): Fit {
    const period = 60_000 / bpm;
    const turn = 2 * Math.PI / period;
    let real = 0;
    let imaginary = 0;
    let power = 0;
    let harmonicPower = 0;
    let bestPower = 0;
    let bestX = 0, bestY = 0;
    for (const window of windows) {
      let xSum = 0;
      let ySum = 0;
      let harmonicX = 0;
      let harmonicY = 0;
      for (const hit of window.hits) {
        const x = Math.cos(hit.at * turn);
        const y = Math.sin(hit.at * turn);
        xSum += hit.weight * x;
        ySum += hit.weight * y;
        harmonicX += hit.weight * (x * x - y * y);
        harmonicY += hit.weight * (2 * x * y);
      }
      const windowPower = xSum ** 2 + ySum ** 2;
      if (windowPower - window.noise > bestPower) {
        bestPower = windowPower - window.noise;
        bestX = xSum;
        bestY = ySum;
      }
      power += windowPower;
      harmonicPower += harmonicX ** 2 + harmonicY ** 2;
      real += xSum;
      imaginary += ySum;
    }
    const global = Math.hypot(real, imaginary) / weight;
    const strength = Math.sqrt(Math.max(0, power - noise) / maxPower);
    const phase = global >= strength * 0.8 ? Math.atan2(imaginary, real) : Math.atan2(bestY, bestX);
    return { bpm, offsetMs: wrap(onsets[0].at + phase / turn, period), strength,
      score: score(bpm, global, strength, harmonicPower) };
  }

  const tolerance = hint ? Math.min(hint.bpm * 0.02, Math.max(0.5, 3 * hint.errorBpm)) : 0;
  const minimum = hint ? Math.max(MIN_BPM, hint.bpm - tolerance) : MIN_BPM;
  const maximum = hint ? Math.min(MAX_BPM, hint.bpm + tolerance) : MAX_BPM;
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || maximum < minimum) return [];

  // Use direct scoring for large gaps and weak normalization where the
  // numerical margin for the sweep may not hold.
  const sweep = weighted.at(-1)!.at <= maximumTempoSeconds * 1000 && maxPower >= noise
    ? createSweep(windows, weight, noise, maxPower, score) : undefined;
  const { refined, refine } = searchTempoGrid(minimum, maximum, measure, sweep);
  // Short clips with few hits need a stronger signal to rule out a chance match.
  const minimumStrength = Math.max(hint ? 0.1 : 0.16, Math.sqrt((hint ? 2 : 3) * randomVariation / maxPower));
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
  if (!hint && result[0]?.bpm > 300) {
    const half = refine(measure(result[0].bpm / 2));
    if (half.strength >= Math.max(0.1, Math.sqrt(2 * randomVariation / maxPower)) &&
        !result.some(candidate => Math.abs(candidate.bpm - half.bpm) < 0.5)) {
      result.push({ bpm: Math.round(half.bpm * 100) / 100, offsetMs: Math.round(half.offsetMs), fitness: Math.min(1, half.score / best) });
    }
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
  let previousBass: number | undefined;
  let previousMid = 0;
  let previousTreble = 0;
  let previousFlux = 0;
  let earlierFlux = 0;
  let baseline = 0;
  let warmup = 3;

  const level = (energy: number) => Math.log1p(80 * Math.sqrt(energy / blockFrames));

  function finishBlock() {
    const bassLevel = level(bassEnergy);
    const midLevel = level(midEnergy);
    const trebleLevel = level(trebleEnergy);
    const flux = previousBass === undefined ? 0 :
      3 * Math.max(0, bassLevel - previousBass) +
      1.5 * Math.max(0, midLevel - previousMid) +
      Math.max(0, trebleLevel - previousTreble);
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
    previousBass = bassLevel;
    previousMid = midLevel;
    previousTreble = trebleLevel;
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
      previousBass = undefined;
      previousFlux = earlierFlux = baseline = 0;
      warmup = 3;
    }
    // Work in 10 ms blocks. Only carry filter state across calls and block boundaries.
    let index = from;
    while (index < end) {
      const begin = index;
      const limit = Math.min(end, begin + blockFrames - count);
      let low = bass, medium = mid;
      let lowEnergy = bassEnergy, mediumEnergy = midEnergy, highEnergy = trebleEnergy;
      for (; index < limit; index++) {
        const sample = mono[index];
        low += (sample - low) * bassRate;
        medium += (sample - medium) * midRate;
        lowEnergy += low * low;
        mediumEnergy += (medium - low) ** 2;
        highEnergy += (sample - medium) ** 2;
      }
      bass = low;
      mid = medium;
      bassEnergy = lowEnergy;
      midEnergy = mediumEnergy;
      trebleEnergy = highEnergy;
      nextFrame += index - begin;
      count += index - begin;
      if (count === blockFrames) finishBlock();
    }
    framesRead += end - from;
  }

  return { add, find: (hint?: TapFit): TempoAnalysis => ({
    candidates: findTempos(onsets, hint), audioMs: Math.round(framesRead / sampleRate * 1000), onsetCount: onsets.length,
  }) };
}
