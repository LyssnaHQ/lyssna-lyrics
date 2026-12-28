import { clamp01 } from "../unit-interval";
import { spectrumAmplitude, spectrumLevel } from "../creator/spectrum-analysis.js";

export const VISUALISER_BARS = 48;
export const VISUALISER_BAR_FILL = 0.62;

// Live FFT amplitudes and saved 16-bit levels share the same display
// scale. Since the encoding is monotonic, only quantize the winning bin.
const decibels = new Float64Array(VISUALISER_BARS);
export function spectrumBars(bars: Uint8Array, levels: Uint16Array | Float32Array,
  columns = 1, column = 0, amplitude = false) {
  const live = levels instanceof Float32Array;
  const scaled = live || amplitude;
  const rows = levels.length / columns;
  const db = bars.length <= decibels.length ? decibels : new Float64Array(bars.length);
  let max = -Infinity;
  let last = rows;
  for (let bar = 0; bar < bars.length; bar++) {
    const first = rows - Math.floor((bar + 1) * rows / bars.length);
    let peak = 0;
    if (live) {
      for (let row = first; row < last; row++) {
        if (levels[row] > peak) peak = levels[row];
      }
      if (peak > 0) peak = spectrumLevel(peak);
    } else {
      for (let row = first; row < last; row++) peak = Math.max(peak, levels[row * columns + column]);
    }
    last = first;
    if (scaled) {
      db[bar] = peak === 0 ? -Infinity : 20 * Math.log10(spectrumAmplitude(peak));
      max = Math.max(max, db[bar]);
    } else {
      bars[bar] = Math.round(Math.min(1, peak / 5400) * 255);
    }
  }
  if (scaled) {
    const floor = Math.max(-120, max - 70);
    for (let bar = 0; bar < bars.length; bar++) {
      bars[bar] = Math.round(clamp01((db[bar] - floor) / 70) * 255);
    }
  }
  return bars;
}

export type VisualiserFrame = {
  canvas: HTMLCanvasElement;
  // Heights and peak are fractions. Horizontal positions use canvas pixels.
  heights: Float32Array;
  rise: Float32Array;
  left: Float32Array;
  barWidth: number;
  peak: number;
};
