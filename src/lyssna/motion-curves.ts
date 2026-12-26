interface Segment {
  start: number;
  end: number;
  from: number;
  to: number;
  width: number;
  a: number;
  b: number;
}

/** Natural cubic spline through `points`. */
export function naturalSpline(points: readonly (readonly [number, number])[]) {
  const n = points.length - 1;
  if (n < 1) return () => NaN;
  // Adjacent rows share an off-diagonal value. Solve the tridiagonal
  // system in place, replacing the right-hand side with the slopes.
  const side: number[] = [];
  for (let i = 0; i < n; i++) side.push(1 / (points[i + 1][0] - points[i][0]));
  const first = side[0], last = side[n - 1];
  const diagonal = [2 * first];
  const slopes = [3 * (points[1][1] - points[0][1]) * first * first];
  for (let i = 1; i < n; i++) {
    const left = side[i - 1], right = side[i];
    diagonal.push(2 * (left + right));
    slopes.push(3 * (
      (points[i][1] - points[i - 1][1]) * left * left +
      (points[i + 1][1] - points[i][1]) * right * right
    ));
  }
  diagonal.push(2 * last);
  slopes.push(3 * (points[n][1] - points[n - 1][1]) * last * last);
  for (let i = 1; i <= n; i++) {
    const ratio = side[i - 1] / diagonal[i - 1];
    diagonal[i] -= ratio * side[i - 1];
    slopes[i] -= ratio * slopes[i - 1];
  }
  slopes[n] /= diagonal[n];
  for (let i = n - 1; i >= 0; i--)
    slopes[i] = (slopes[i] - side[i] * slopes[i + 1]) / diagonal[i];

  // Build the coefficients once per preset, outside the frame loop.
  const segments: Segment[] = [];
  for (let i = 0; i < n; i++) {
    const [start, from] = points[i];
    const [end, to] = points[i + 1];
    const width = end - start, rise = to - from;
    segments.push({
      start, end, from, to, width,
      a: slopes[i] * width - rise,
      b: -slopes[i + 1] * width + rise,
    });
  }
  const sample = (x: number) => {
    let i = 0;
    while (i + 1 < n && segments[i].end < x) i++;
    const { start, width, from, to, a, b } = segments[i];
    const t = (x - start) / width;
    return (1 - t) * from + t * to + t * (1 - t) * (a * (1 - t) + b * t);
  };
  // Inactive and finished syllables reuse these samples every frame.
  const start = sample(0), end = sample(1);
  return (x: number) => Object.is(x, 0) ? start : x === 1 ? end : sample(x);
}

// Only the rise follows lift strength. Unsung words stay level with the
// inactive line's 0.01em baseline, including at high custom strengths.
export function wordCurves(idle: number, peak: number, letterPeak: number, lift: number, glow: number) {
  return {
    scale: naturalSpline([[0, idle], [0.7, peak], [1, 1]]),
    letterScale: naturalSpline([[0, 1], [0.7, letterPeak], [1, 1]]),
    lift: naturalSpline([[0, 1 / 100], [0.9, -lift / 60], [1, 0]]),
    glow: naturalSpline([[0, 0], [0.15, glow], [0.6, glow], [1, 0]]),
  };
}
