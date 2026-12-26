const lowFrequency = 40;
const frequencyRatio = 20_000 / lowFrequency;
export const spectrumFrequency = (position) => lowFrequency * frequencyRatio ** position;
export const spectrumFrequencyPosition = (hz) => Math.log(hz / lowFrequency) / Math.log(frequencyRatio);

export const SPECTRUM_WINDOW_SIZE = 4096;
export const VOICE_SPECTRUM_CONTEXT_SECONDS = 0.5;

const melBase = 700;
const voiceLow = 80;
const voiceHigh = 8_000;
const voiceRatio = (voiceHigh + melBase) / (voiceLow + melBase);
export const voiceSpectrumFrequency = (position) => (voiceLow + melBase) * voiceRatio ** position - melBase;
export const voiceSpectrumFrequencyPosition = (hz) => Math.log((hz + melBase) / (voiceLow + melBase)) / Math.log(voiceRatio);

function spectrumWindow(size) {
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
  return { size, taper, reversed, cosine, sine };
}

let bassWindow;
let transientWindow;
let voiceWindow;

// Keep boundary reads out of the FFT loops, even on recordings shorter
// than one window. Only analysers that reach an edge need scratch space.
function paddedChannel(input, start, output) {
  const from = Math.max(0, start);
  const to = Math.min(input.length, start + output.length);
  output.fill(0);
  if (from < to) output.set(input.subarray(from, to), from - start);
  return output;
}

function spectrumBand(window, sampleRate, rows, firstRow, endRow, frequency = spectrumFrequency, sideLevel = 0) {
  const { size, taper, reversed, cosine, sine } = window;
  const real = new Float32Array(size);
  const imaginary = new Float32Array(size);
  const edges = Float32Array.from({ length: endRow - firstRow + 1 }, (_, edge) =>
    Math.min(size / 2 - 1, frequency(1 - (firstRow + edge) / rows) * size / sampleRate));
  // Include the next bin for sub-bin interpolation at the top edge.
  const binCount = Math.floor(edges[0]) + 2;
  const monoPower = (bin) => real[bin] ** 2 + imaginary[bin] ** 2;
  function voicePower(bin) {
    // Recover the mid and side spectra from one complex transform.
    const mirror = (size - bin) & (size - 1);
    const midPower = ((real[bin] + real[mirror]) ** 2 + (imaginary[bin] - imaginary[mirror]) ** 2) / 4;
    const sidePower = ((imaginary[bin] + imaginary[mirror]) ** 2 + (real[mirror] - real[bin]) ** 2) / 4;
    const centred = Math.max(0, (midPower - sidePower) / (midPower + sidePower) || 0);
    return midPower * (sideLevel + (1 - sideLevel) * centred ** 3);
  }
  let leftEdge, rightEdge;
  return (left, right, center, output, offset, mask) => {
    let start = center - size / 2;
    if (mask === -1 && (start | 0) === start && (start < 0 || start + size > Math.min(left.length, right.length))) {
      const mono = left === right;
      left = paddedChannel(left, start, leftEdge ??= new Float32Array(size));
      right = mono ? left : paddedChannel(right, start, rightEdge ??= new Float32Array(size));
      start = 0;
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
  };
}

export function createSpectrumAnalyser(sampleRate, rows) {
  bassWindow ??= spectrumWindow(SPECTRUM_WINDOW_SIZE);
  transientWindow ??= spectrumWindow(1024);
  const split = Math.ceil((1 - spectrumFrequencyPosition(600)) * rows);
  const bass = spectrumBand(bassWindow, sampleRate, rows, split, rows);
  const transients = spectrumBand(transientWindow, sampleRate, rows, 0, split);
  return (left, right, center, output, offset = 0, mask = -1) => {
    bass(left, right, center, output, offset, mask);
    transients(left, right, center, output, offset, mask);
  };
}

export function createVoiceSpectrumAnalyser(sampleRate, rows) {
  voiceWindow ??= spectrumWindow(2048);
  transientWindow ??= spectrumWindow(1024);
  const longStart = Math.floor((1 - voiceSpectrumFrequencyPosition(1800)) * rows);
  const shortEnd = Math.ceil((1 - voiceSpectrumFrequencyPosition(900)) * rows);
  const long = spectrumBand(voiceWindow, sampleRate, rows, longStart, rows, voiceSpectrumFrequency, 0.12);
  const short = spectrumBand(transientWindow, sampleRate, rows, 0, shortEnd, voiceSpectrumFrequency, 0.12);
  const frequencies = Float32Array.from({ length: rows }, (_, row) => voiceSpectrumFrequency(1 - (row + 0.5) / rows));
  const blend = Float32Array.from(frequencies, hz => Math.min(1, Math.max(0, (hz - 900) / 900)));
  const tilt = Float32Array.from(frequencies, hz => hz <= sampleRate / 2 ? Math.sqrt(Math.max(1, hz / 500)) : 0);
  const shortAmplitudes = new Float32Array(shortEnd);

  function measure(left, right, center, output) {
    long(left, right, center, output, 0, -1);
    short(left, right, center, shortAmplitudes, 0, -1);
    for (let row = 0; row < longStart; row++) output[row] = shortAmplitudes[row] * Math.sqrt(0.6);
    for (let row = longStart; row < shortEnd; row++) {
      output[row] = Math.sqrt((1 - blend[row]) * output[row] ** 2 + blend[row] * 0.6 * shortAmplitudes[row] ** 2);
    }
  }

  // Estimate each band's steady background from the lower part of a short history.
  // Sparse samples keep the cost independent of the zoom level.
  const historySize = 12;
  const step = Math.max(1, Math.round(sampleRate * VOICE_SPECTRUM_CONTEXT_SECONDS / historySize));
  const history = new Float32Array(rows * historySize);
  const background = new Float32Array(rows);
  const sample = new Float32Array(rows);
  let slot = 0;
  let next = -Infinity;
  let previous = -Infinity;

  function remember(amplitudes) {
    for (let row = 0; row < rows; row++) history[slot * rows + row] = amplitudes[row] ** 2;
    slot = (slot + 1) % historySize;
  }

  return (left, right, center, output) => {
    const oldest = center - step * historySize;
    if (next < oldest || center < previous) {
      history.fill(0);
      next = oldest;
      slot = 0;
    }
    let changed = false;
    for (; next <= center - step; next += step) {
      measure(left, right, next, sample);
      remember(sample);
      changed = true;
    }
    measure(left, right, center, output);
    if (next <= center) {
      remember(output);
      next += step;
      changed = true;
    }
    previous = center;

    for (let row = 0; row < rows; row++) {
      if (changed) {
        let lowest = Infinity;
        let second = Infinity;
        let third = Infinity;
        for (let at = row; at < history.length; at += rows) {
          const energy = history[at];
          if (energy <= lowest) {
            third = second;
            second = lowest;
            lowest = energy;
          } else if (energy <= second) {
            third = second;
            second = energy;
          } else if (energy < third) third = energy;
        }
        background[row] = third * 0.8;
      }
      const energy = output[row] ** 2;
      output[row] = Math.sqrt(Math.max(energy * 0.12, energy - background[row])) * tilt[row];
    }
  };
}

export const spectrumLevel = (amplitude) => Math.min(65535, Math.round(Math.log10(1 + amplitude * 2048) / 4 * 65535));
export const spectrumAmplitude = (level) => (10 ** (level * 4 / 65535) - 1) / 2048;
