import { spectrumBand, voiceSpectrumFrequency, voiceSpectrumFrequencyPosition } from "./spectrum-analysis";

export const VOICE_SPECTRUM_CONTEXT_SECONDS = 0.5;

export function createVoiceSpectrumAnalyser(sampleRate: number, rows: number) {
  const longStart = Math.floor((1 - voiceSpectrumFrequencyPosition(1800)) * rows);
  const shortEnd = Math.ceil((1 - voiceSpectrumFrequencyPosition(900)) * rows);
  const long = spectrumBand(2048, sampleRate, rows, longStart, rows, voiceSpectrumFrequency, 0.12);
  const short = spectrumBand(1024, sampleRate, rows, 0, shortEnd, voiceSpectrumFrequency, 0.12);
  const blend = new Float32Array(rows);
  const tilt = new Float32Array(rows);
  for (let row = 0; row < rows; row++) {
    const hz = Math.fround(voiceSpectrumFrequency(1 - (row + 0.5) / rows));
    blend[row] = Math.min(1, Math.max(0, (hz - 900) / 900));
    tilt[row] = hz <= sampleRate / 2 ? Math.sqrt(Math.max(1, hz / 500)) : 0;
  }
  const shortAmplitudes = new Float32Array(shortEnd);

  function measure(left: Float32Array, right: Float32Array, center: number, output: Float32Array) {
    if (!long(left, right, center, output, 0, -1)) {
      output.fill(0, 0, longStart);
      return false;
    }
    short(left, right, center, shortAmplitudes, 0, -1);
    for (let row = 0; row < longStart; row++) output[row] = shortAmplitudes[row] * Math.sqrt(0.6);
    for (let row = longStart; row < shortEnd; row++) {
      output[row] = Math.sqrt((1 - blend[row]) * output[row] ** 2 + blend[row] * 0.6 * shortAmplitudes[row] ** 2);
    }
    return true;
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

  function remember(amplitudes: Float32Array) {
    for (let row = 0; row < rows; row++) history[slot * rows + row] = amplitudes[row] ** 2;
    slot = (slot + 1) % historySize;
  }

  return (left: Float32Array, right: Float32Array, center: number, output: Float32Array) => {
    const oldest = center - step * historySize;
    // Invalid media times must not leave the history loop advancing by
    // less than one representable step. Keep the last good history intact.
    if (!Number.isSafeInteger(Math.trunc(center)) || !Number.isSafeInteger(Math.trunc(oldest))) {
      output.fill(0, 0, rows);
      return false;
    }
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
    const active = measure(left, right, center, output);
    if (next <= center) {
      remember(output);
      next += step;
      changed = true;
    }
    previous = center;
    if (!active && !changed) return false;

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
    return active;
  };
}
