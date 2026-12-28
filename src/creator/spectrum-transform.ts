export const SPECTRUM_WINDOW_SIZE = 4096;
export type WindowSize = 1024 | 2048 | typeof SPECTRUM_WINDOW_SIZE;

function windowTables(size: WindowSize) {
  const taper = new Float32Array(size);
  const reversed = new Uint16Array(size / 2);
  const cosine = new Float32Array(size / 2);
  const sine = new Float32Array(size / 2);
  // Fold the half-scale of the mid/side mix into the Hann window.
  for (let i = 0; i < size; i++) {
    taper[i] = 0.25 * (1 - Math.cos(2 * Math.PI * i / (size - 1)));
  }
  for (let i = 0; i < size / 2; i++) {
    reversed[i] = (reversed[i >> 1] >> 1) | (i & 1 ? size / 2 : 0);
    cosine[i] = Math.cos(-2 * Math.PI * i / size);
    sine[i] = Math.sin(-2 * Math.PI * i / size);
  }
  return { taper, reversed, cosine, sine };
}

const tables: Partial<Record<WindowSize, ReturnType<typeof windowTables>>> = {};

// Keep every band's samples in bit-reversed order so both transforms
// finish with the same increasing frequency order.
export function spectrumTransform(size: WindowSize, bins: number) {
  const { taper, reversed, cosine, sine } = tables[size] ??= windowTables(size);
  const real = new Float32Array(size);
  const imaginary = new Float32Array(size);
  const halfSize = size >> 1;
  const quarter = size >> 2;

  // DC and Nyquist are real. In the next stage they supply the DC
  // and quarter-turn butterflies. Evaluate these branches up front.
  function realStages(left: Float32Array, right: Float32Array, start: number, mask: number) {
    const c = cosine[quarter];
    let symmetric = true;
    let magnitude = 0;
    // Fuse the first two stages, retaining the intermediate Float32 rounding.
    for (let i = 0; i < quarter; i++) {
      const j = i + quarter, k = i + halfSize, l = k + quarter;
      const a = (start + i) & mask, b = (start + j) & mask;
      const u = (start + k) & mask, v = (start + l) & mask;
      const x = Math.fround(((left[a] ?? 0) + (right[a] ?? 0)) * taper[i]);
      const y = Math.fround(((left[b] ?? 0) + (right[b] ?? 0)) * taper[j]);
      const z = Math.fround(((left[u] ?? 0) + (right[u] ?? 0)) * taper[k]);
      const w = Math.fround(((left[v] ?? 0) + (right[v] ?? 0)) * taper[l]);
      magnitude += Math.abs(x) + Math.abs(y) + Math.abs(z) + Math.abs(w);
      const sumX = Math.fround(x + z), diffX = Math.fround(x - z);
      const sumY = Math.fround(y + w), diffY = Math.fround(y - w);
      const index = reversed[i];
      real[index] = sumX + sumY;
      real[index + 2] = sumX - sumY;
      real[index + 1] = diffX + c * diffY;
      real[index + 3] = diffX - c * diffY;
      imaginary[index + 1] = -diffY;
      imaginary[index + 3] = diffY;
      if (real[index + 1] !== real[index + 3]) symmetric = false;
    }
    // The sum of magnitudes bounds every stage. Keep headroom for
    // Float32 rounding. On overflow or NaN retain all complex products.
    if (!(magnitude < 1e38)) return;
    imaginary[0] = imaginary[halfSize] = 0;
    for (let width = 8; width <= size; width *= 2) {
      const half = width >> 1;
      for (let a = 0; a < size; a += width) {
        const b = a + half, j = a + (half >> 1), k = j + half;
        const x = real[a], y = real[b], z = real[j], w = real[k];
        real[a] = x + y;
        real[b] = x - y;
        real[j] = z + c * w;
        real[k] = z - c * w;
        imaginary[j] = -w;
        imaginary[k] = w;
        if (real[j] !== real[k]) symmetric = false;
      }
    }
    // The computed cosine of pi/2 is slightly above zero. Even that small term can
    // break the conjugate symmetry of sparse input after rounding.
    return symmetric;
  }

  // Bin i and its reflection use the same inputs. Store the conjugate
  // difference at half - i to avoid a second group of butterflies.
  function positiveFrequencies() {
    for (let width = 8; width <= size; width *= 2) {
      const half = width >> 1;
      const stride = size / width;
      const limit = Math.min(half >> 1, bins);
      for (let i = 1; i < limit; i++) {
        const c = cosine[i * stride], s = sine[i * stride];
        for (let a = i, other = half - i; a < size; a += width, other += width) {
          const b = a + half;
          const ar = real[a], ai = imaginary[a], br = real[b], bi = imaginary[b];
          const re = c * br - s * bi, im = s * br + c * bi;
          real[other] = ar - re;
          imaginary[other] = im - ai;
          real[a] = ar + re;
          imaginary[a] = ai + im;
        }
      }
    }
  }

  // Keep the mirrored bins needed for stereo separation. When only
  // symmetry failed, DC and the quarter turns are already complete.
  function run(left: Float32Array, right: Float32Array, start: number, mask: number, stereo: boolean) {
    // A real transform can finish from its positive bins (true) or
    // from both halves (false). Undefined needs every complex stage.
    const symmetric = stereo ? undefined : realStages(left, right, start, mask);
    if (symmetric) return positiveFrequencies();
    if (symmetric === undefined) {
      for (let i = 0; i < halfSize; i++) {
        const j = i + halfSize;
        const a = (start + i) & mask, b = (start + j) & mask;
        const la = left[a] ?? 0, ra = right[a] ?? 0;
        const lb = left[b] ?? 0, rb = right[b] ?? 0;
        const midA = Math.fround((la + ra) * taper[i]);
        const midB = Math.fround((lb + rb) * taper[j]);
        const sideA = Math.fround((la - ra) * taper[i]);
        const sideB = Math.fround((lb - rb) * taper[j]);
        const index = reversed[i];
        real[index] = midA + midB;
        real[index + 1] = midA - midB;
        imaginary[index] = sideA + sideB;
        imaginary[index + 1] = sideA - sideB;
      }
      if (!stereo) imaginary.fill(0);
    }
    const prepared = symmetric === false;
    // Ignore bins past the requested band, except for the reflected
    // frequencies used to recover the mid and side channels.
    for (let width = 4; width <= size; width *= 2) {
      const half = width >> 1;
      const stride = size / width;
      const limit = Math.min(half, stereo ? bins * 2 : bins);
      for (let bin = prepared ? 1 : 0; bin < limit; bin++) {
        if (prepared && bin === (half >> 1)) continue;
        const i = bin < bins ? bin : bin + half - limit;
        const c = cosine[i * stride], s = sine[i * stride];
        for (let a = i; a < size; a += width) {
          const b = a + half;
          const ar = real[a], ai = imaginary[a], br = real[b], bi = imaginary[b];
          const re = c * br - s * bi, im = s * br + c * bi;
          real[b] = ar - re;
          imaginary[b] = ai - im;
          real[a] = ar + re;
          imaginary[a] = ai + im;
        }
      }
    }
  }

  return { real, imaginary, run };
}
