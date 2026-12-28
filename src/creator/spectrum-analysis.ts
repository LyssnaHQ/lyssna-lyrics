import { spectrumTransform, SPECTRUM_WINDOW_SIZE, type WindowSize } from "./spectrum-transform";

export { SPECTRUM_WINDOW_SIZE };

const lowFrequency = 40;
const frequencyRatio = 20_000 / lowFrequency;
export const spectrumFrequency = (position: number) => lowFrequency * frequencyRatio ** position;
export const spectrumFrequencyPosition = (hz: number) => Math.log(hz / lowFrequency) / Math.log(frequencyRatio);

const melBase = 700;
const voiceLow = 80;
const voiceHigh = 8_000;
const voiceRatio = (voiceHigh + melBase) / (voiceLow + melBase);
export const voiceSpectrumFrequency = (position: number) => (voiceLow + melBase) * voiceRatio ** position - melBase;
export const voiceSpectrumFrequencyPosition = (hz: number) => Math.log((hz + melBase) / (voiceLow + melBase)) / Math.log(voiceRatio);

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
  const edges = new Float32Array(endRow - firstRow + 1);
  for (let edge = 0; edge < edges.length; edge++) {
    edges[edge] = Math.min(size / 2 - 1, frequency(1 - (firstRow + edge) / rows) * size / sampleRate);
  }
  // Include the next bin for sub-bin interpolation at the top edge.
  const binCount = Math.floor(edges[0]) + 2;
  const { real, imaginary, run } = spectrumTransform(size, binCount);
  const monoPower = (bin: number) => real[bin] ** 2 + imaginary[bin] ** 2;
  function voicePower(bin: number) {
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
    run(left, right, start, mask, stereo);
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

// Map four decades onto the full 16-bit range. Nonnegative amplitudes
// can round to the nearest level with one floor per cell.
const levelScale = 65535 / (4 * Math.LN10);
export const spectrumLevel = (amplitude: number) => Math.min(65535, Math.floor(Math.log(1 + amplitude * 2048) * levelScale + 0.5));
export const spectrumAmplitude = (level: number) => (10 ** (level * 4 / 65535) - 1) / 2048;
