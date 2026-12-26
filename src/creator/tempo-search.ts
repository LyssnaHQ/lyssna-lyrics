const coarseStep = 0.1;
const peakCount = 16;
const fineStep = 0.01;

export type Fit = { bpm: number; offsetMs: number; strength: number; score: number };
type TempoWindow = { hits: { at: number; weight: number }[] };
export type Score = (bpm: number, global: number, strength: number, harmonicPower: number) => number;

// Each onset rotates by a constant angle per BPM step. Walk the grid in short
// runs so the innermost loop needs no trig, and reset every run to limit drift.
export function createSweep(windows: TempoWindow[], weight: number, noise: number, maxPower: number, score: Score) {
  const run = 256;
  const buffer = () => new Float64Array(run);
  const x = buffer(), y = buffer(), hx = buffer(), hy = buffer();
  const real = buffer(), imaginary = buffer(), power = buffer(), harmonic = buffer();
  return (grid: number[], stepBpm: number) => {
    const scores = new Float64Array(grid.length);
    const step = 2 * Math.PI * stepBpm / 60_000;

    for (let start = 0; start < grid.length; start += run) {
      const length = Math.min(run, grid.length - start);
      const turn = 2 * Math.PI / (60_000 / grid[start]);
      real.fill(0);
      imaginary.fill(0);
      power.fill(0);
      harmonic.fill(0);
      for (const window of windows) {
        x.fill(0);
        y.fill(0);
        hx.fill(0);
        hy.fill(0);
        for (const hit of window.hits) {
          const dx = Math.cos(hit.at * step), dy = Math.sin(hit.at * step);
          let a = Math.cos(hit.at * turn), b = Math.sin(hit.at * turn);
          const w = hit.weight;
          for (let i = 0; i < length; i++) {
            x[i] += w * a;
            y[i] += w * b;
            hx[i] += w * (a * a - b * b);
            hy[i] += w * (2 * a * b);
            const next = a * dx - b * dy;
            b = a * dy + b * dx;
            a = next;
          }
        }
        for (let i = 0; i < length; i++) {
          real[i] += x[i];
          imaginary[i] += y[i];
          power[i] += x[i] ** 2 + y[i] ** 2;
          harmonic[i] += hx[i] ** 2 + hy[i] ** 2;
        }
      }
      for (let i = 0; i < length; i++) {
        const global = Math.hypot(real[i], imaginary[i]) / weight;
        const strength = Math.sqrt(Math.max(0, power[i] - noise) / maxPower);
        scores[start + i] = score(grid[start + i], global, strength, harmonic[i]);
      }
    }
    return scores;
  };
}

const margin = 0.0002;

function coarsePeaks(grid: number[], measure: (bpm: number) => Fit, estimates?: Float64Array) {
  const exact: Fit[] = [];
  const at = (i: number) => exact[i] ??= measure(grid[i]);
  if (!estimates) {
    return grid.map(measure).filter((point, i, points) =>
      point.score >= (points[i - 1]?.score ?? 0) && point.score >= (points[i + 1]?.score ?? 0));
  }

  // Keep a wide margin for roundoff, especially near zero after noise subtraction.
  // Only unambiguous peaks can set a cutoff. Recheck ties and all potential winners
  // with direct trig so ranking, phase and refinement use the exact grid.
  const last = grid.length - 1;
  // The upper endpoint may be less than one full step away.
  estimates[last] = at(last).score;
  const certain: number[] = [], possible: number[] = [];
  for (let i = 0; i <= last; i++) {
    const neighbor = Math.max(estimates[i - 1] ?? 0, estimates[i + 1] ?? 0);
    if (estimates[i] + margin < neighbor) continue;
    possible.push(i);
    if (estimates[i] > neighbor + margin) certain.push(estimates[i]);
  }
  const cutoff = (certain.sort((a, b) => b - a)[peakCount - 1] ?? 0) - margin;
  const peaks: Fit[] = [];
  for (const i of possible) {
    if (estimates[i] < cutoff) continue;
    const point = at(i);
    if (i && estimates[i] <= estimates[i - 1] + margin && point.score < at(i - 1).score) continue;
    if (i < last && estimates[i] <= estimates[i + 1] + margin && point.score < at(i + 1).score) continue;
    peaks.push(point);
  }
  return peaks;
}

export function searchTempoGrid(minimum: number, maximum: number, measure: (bpm: number) => Fit,
  sweep?: ReturnType<typeof createSweep>) {
  const grid: number[] = [];
  for (let bpm = minimum; bpm < maximum; bpm += coarseStep) grid.push(bpm);
  grid.push(maximum);
  const peaks = coarsePeaks(grid, measure, sweep?.(grid, coarseStep)).sort((a, b) => b.score - a.score);

  function refine(point: Fit) {
    const nearby: number[] = [];
    for (let delta = -coarseStep; delta <= coarseStep; delta += fineStep) {
      const bpm = Math.round((point.bpm + delta) * 100) / 100;
      if (bpm >= minimum && bpm <= maximum) nearby.push(bpm);
    }
    // A half-tempo or tap hint can land on a rounding boundary, skipping or
    // repeating a hundredth. Only sweep uniformly spaced neighborhoods.
    const uniform = nearby.every((bpm, i) => Math.abs(bpm - nearby[0] - i * fineStep) < 1e-10);
    const estimates = uniform ? sweep?.(nearby, fineStep) : undefined;
    const cutoff = estimates ? Math.max(point.score, ...estimates) - margin : 0;
    let best = point;
    for (let i = 0; i < nearby.length; i++) {
      if (estimates && estimates[i] < cutoff) continue;
      const candidate = measure(nearby[i]);
      if (candidate.score > best.score) best = candidate;
    }
    return best;
  }
  const refined = peaks.slice(0, peakCount).map(refine).sort((a, b) => b.score - a.score);
  return { refined, refine };
}
