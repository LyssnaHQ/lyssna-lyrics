const lowFrequency = 40;
const frequencyRatio = 20_000 / lowFrequency;
export const spectrumFrequency = (position: number) => lowFrequency * frequencyRatio ** position;
export const spectrumFrequencyPosition = (hz: number) => Math.log(hz / lowFrequency) / Math.log(frequencyRatio);

export const SPECTRUM_WINDOW_SIZE = 4096;

const melBase = 700;
const voiceLow = 80;
const voiceHigh = 8_000;
const voiceRatio = (voiceHigh + melBase) / (voiceLow + melBase);
export const voiceSpectrumFrequency = (position: number) => (voiceLow + melBase) * voiceRatio ** position - melBase;
export const voiceSpectrumFrequencyPosition = (hz: number) => Math.log((hz + melBase) / (voiceLow + melBase)) / Math.log(voiceRatio);

function spectrumWindow(size: number) {
  const taper = new Float32Array(size);
  const reversed = new Uint16Array(size / 2);
  const cosine = new Float32Array(size / 2);
  const sine = new Float32Array(size / 2);
  for (let i = 0; i < size; i++) {
    taper[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (size - 1)));
  }
  for (let i = 0; i < size / 2; i++) {
    reversed[i] = (reversed[i >> 1] >> 1) | (i & 1 ? size / 2 : 0);
    cosine[i] = Math.cos(-2 * Math.PI * i / size);
    sine[i] = Math.sin(-2 * Math.PI * i / size);
  }
  return { taper, reversed, cosine, sine };
}

// Reuse the taper and rotations across analysers, including Voice view.
// Each band still owns the scratch buffers that change per column.
type WindowSize = 1024 | 2048 | typeof SPECTRUM_WINDOW_SIZE;
const windows: Partial<Record<WindowSize, ReturnType<typeof spectrumWindow>>> = {};

// Keep boundary reads out of the FFT loops, even on recordings shorter
// than one window. Only analysers that reach an edge need scratch space.
function paddedChannel(input: Float32Array, start: number, output: Float32Array) {
  const from = Math.max(0, start);
  const to = Math.min(input.length, start + output.length);
  output.fill(0);
  if (from < to) output.set(input.subarray(from, to), from - start);
  return output;
}

export function spectrumBand(size: WindowSize, sampleRate: number, rows: number, firstRow: number, endRow: number,
  frequency = spectrumFrequency, sideLevel = 0) {
  const { taper, reversed, cosine, sine } = windows[size] ??= spectrumWindow(size);
  const real = new Float32Array(size);
  const imaginary = new Float32Array(size);
  const edges = new Float32Array(endRow - firstRow + 1);
  for (let edge = 0; edge < edges.length; edge++) {
    edges[edge] = Math.min(size / 2 - 1, frequency(1 - (firstRow + edge) / rows) * size / sampleRate);
  }
  // Include the next bin for sub-bin interpolation at the top edge.
  const binCount = Math.floor(edges[0]) + 2;
  const monoPower = (bin: number) => real[bin] ** 2 + imaginary[bin] ** 2;
  function voicePower(bin: number) {
    // Recover the mid and side spectra from one complex transform.
    const mirror = (size - bin) & (size - 1);
    const midPower = ((real[bin] + real[mirror]) ** 2 + (imaginary[bin] - imaginary[mirror]) ** 2) / 4;
    const sidePower = ((imaginary[bin] + imaginary[mirror]) ** 2 + (real[mirror] - real[bin]) ** 2) / 4;
    const centred = Math.max(0, (midPower - sidePower) / (midPower + sidePower) || 0);
    return midPower * (sideLevel + (1 - sideLevel) * centred ** 3);
  }
  let leftEdge: Float32Array | undefined, rightEdge: Float32Array | undefined;
  return (left: Float32Array, right: Float32Array, center: number, output: Float32Array, offset: number, mask: number) => {
    let start = center - size / 2;
    if (mask === -1 && (start | 0) === start && (start < 0 || start + size > Math.min(left.length, right.length))) {
      const mono = left === right;
      left = paddedChannel(left, start, leftEdge ??= new Float32Array(size));
      right = mono ? left : paddedChannel(right, start, rightEdge ??= new Float32Array(size));
      start = 0;
    }
    // Empty recording gaps and leading padding have an exact zero spectrum.
    if (mask === -1 && (start | 0) === start && left[start] === 0 && right[start] === 0) {
      let i = start + 1;
      while (i < start + size && left[i] === 0 && right[i] === 0) i++;
      if (i === start + size) {
        output.fill(0, offset + firstRow, offset + endRow);
        return false;
      }
    }
    const stereo = sideLevel !== 0 && left !== right;
    const powerAt = stereo ? voicePower : monoPower;
    // The first butterfly pairs samples half a window apart. Round to
    // Float32 as in the input buffer, then write their sum and difference.
    const halfSize = size >> 1;
    if (stereo) {
      for (let i = 0; i < halfSize; i++) {
        const j = i + halfSize;
        const a = (start + i) & mask;
        const b = (start + j) & mask;
        const la = left[a] ?? 0, ra = right[a] ?? 0;
        const lb = left[b] ?? 0, rb = right[b] ?? 0;
        const midA = Math.fround((la + ra) * taper[i] / 2);
        const midB = Math.fround((lb + rb) * taper[j] / 2);
        const sideA = Math.fround((la - ra) * taper[i] / 2);
        const sideB = Math.fround((lb - rb) * taper[j] / 2);
        const index = reversed[i];
        real[index] = midA + midB;
        real[index + 1] = midA - midB;
        imaginary[index] = sideA + sideB;
        imaginary[index + 1] = sideA - sideB;
      }
    } else {
      imaginary.fill(0);
      for (let i = 0; i < halfSize; i++) {
        const j = i + halfSize;
        const a = (start + i) & mask;
        const b = (start + j) & mask;
        const x = Math.fround(((left[a] ?? 0) + (right[a] ?? 0)) * taper[i] / 2);
        const y = Math.fround(((left[b] ?? 0) + (right[b] ?? 0)) * taper[j] / 2);
        const index = reversed[i];
        real[index] = x + y;
        real[index + 1] = x - y;
      }
    }
    // Later stages combine matching indices from adjacent blocks. Once
    // the block is wider than the requested band, higher indices cannot
    // contribute. Stereo separation also reads the mirrored frequencies.
    for (let width = 4; width <= size; width *= 2) {
      const half = width >> 1;
      const stride = size / width;
      const limit = Math.min(half, stereo ? binCount * 2 : binCount);
      // Every block uses the same rotation for a given bin.
      for (let bin = 0; bin < limit; bin++) {
        const i = bin < binCount ? bin : bin + half - limit;
        const c = cosine[i * stride];
        const s = sine[i * stride];
        for (let a = i; a < size; a += width) {
          const b = a + half;
          // Read both inputs before writing either output to the same buffers.
          const ar = real[a], ai = imaginary[a];
          const br = real[b], bi = imaginary[b];
          const re = c * br - s * bi;
          const im = s * br + c * bi;
          real[b] = ar - re;
          imaginary[b] = ai - im;
          real[a] = ar + re;
          imaginary[a] = ai + im;
        }
      }
    }
    // Narrow rows descend through the same pair of bins, then reuse the
    // lower bin as the next upper one. Keep both powers in full precision.
    let lastBin = -1;
    let lower = 0, upper = 0;
    for (let row = firstRow; row < endRow; row++) {
      const low = edges[row - firstRow + 1];
      const high = edges[row - firstRow];
      let power = 0;
      if (high - low < 1) {
        const center = (low + high) / 2;
        const bin = Math.floor(center);
        if (bin !== lastBin) {
          upper = bin + 1 === lastBin ? lower : powerAt(bin + 1);
          lower = powerAt(bin);
          lastBin = bin;
        }
        power = lower + (center - bin) * (upper - lower);
      } else {
        for (let bin = Math.ceil(low); bin <= high; bin++) power = Math.max(power, powerAt(bin));
      }
      output[offset + row] = Math.sqrt(power) / size;
    }
    return true;
  };
}

export function createSpectrumAnalyser(sampleRate: number, rows: number) {
  const split = Math.ceil((1 - spectrumFrequencyPosition(600)) * rows);
  const bass = spectrumBand(SPECTRUM_WINDOW_SIZE, sampleRate, rows, split, rows);
  const transients = spectrumBand(1024, sampleRate, rows, 0, split);
  return (left: Float32Array, right: Float32Array, center: number, output: Float32Array, offset = 0, mask = -1) => {
    // The longer window covers the short one. An empty window also
    // lets callers skip packing a column in a freshly allocated tile.
    if (!bass(left, right, center, output, offset, mask)) {
      output.fill(0, offset, offset + split);
      return false;
    }
    transients(left, right, center, output, offset, mask);
    return true;
  };
}

export const spectrumLevel = (amplitude: number) => Math.min(65535, Math.round(Math.log10(1 + amplitude * 2048) / 4 * 65535));
export const spectrumAmplitude = (level: number) => (10 ** (level * 4 / 65535) - 1) / 2048;
