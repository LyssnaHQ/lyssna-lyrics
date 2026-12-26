import { spectrumAmplitude, spectrumLevel, spectrumFrequencyPosition, voiceSpectrumFrequencyPosition } from "./spectrum-analysis.js";
import { colourIndex, LEVEL_SPAN } from "./spectrum-palette";

export const pitchScaleKey = "lyssna.ttml-spectrum-pitch-scale";
export const volumeScaleKey = "lyssna.ttml-spectrum-volume-scale";
export type Scale = "log" | "linear";
export const validScale = (value: unknown): value is Scale => value === "log" || value === "linear";
export const audioGainCenter = 0.5;

export function frequencyAxis(voice: boolean, scale: Scale) {
  const low = voice ? 80 : 50;
  const high = voice ? 8000 : 20000;
  const ratio = high / low;
  const log = scale === "log";
  return {
    frequency: (position: number) => log ? low * ratio ** position : low + (high - low) * position,
    position: (hz: number) => log ? Math.log(hz / low) / Math.log(ratio) : (hz - low) / (high - low),
    ticks: (height: number) => {
      const labels = voice
        ? log ? [8000, 4000, 2000, 1000, 500, 250, 125] : [8000, 6000, 4000, 2000]
        : log ? [20000, 10000, 5000, 2000, 1000, 500, 200, 100] : [20000, 15000, 10000, 5000];
      if (log && height < 160) return voice ? [4000, 1000, 250] : [10000, 5000, 1000, 500, 100];
      return labels;
    },
  };
}

// Recording and timing assistance keep the original FFT rows. Only remap
// the display, including the mel-spaced rows produced by Voice view.
export function displayRows(rows: number, voice: boolean, scale: Scale) {
  const axis = frequencyAxis(voice, scale);
  const position = voice ? voiceSpectrumFrequencyPosition : spectrumFrequencyPosition;
  const edge = (y: number) => Math.max(0, Math.min(rows, (1 - position(axis.frequency(1 - y / rows))) * rows));
  let end = edge(0);
  return Array.from({ length: rows }, (_, y) => {
    const start = end;
    end = edge(y + 1);
    const center = Math.max(0, Math.min(rows - 1, edge(y + 0.5) - 0.5));
    const first = end - start > 1 ? Math.ceil(start - 0.5) : Math.floor(center);
    const last = end - start > 1 ? Math.min(rows - 1, Math.floor(end - 0.5)) : Math.ceil(center);
    return { first, last, mix: end - start > 1 ? -1 : center - first };
  });
}

// Invert spectrumLevel's packed magnitude. Match the app's 4 / FFT size
// normalization and preserve the original Float32 decibel rounding.
function logLevel(encoded: number) {
  return Math.fround(Math.max(-96, Math.min(0, 20 * Math.log10(spectrumAmplitude(encoded) * 4))));
}

export function displayPalette(table: Uint8ClampedArray, gain: number, scale: Scale) {
  const palette = new Uint32Array(table.buffer);
  const colors = new Uint32Array(65536);
  const offset = 80 + 20 * Math.log10(gain / audioGainCenter);
  const indexAt = scale === "log"
    ? (i: number) => Math.max(0, Math.min(255, Math.round((logLevel(i) + offset) * 255 / 76)))
    : (i: number) => colourIndex(i, gain);
  colors[0] = palette[0];
  if (gain < 0) {
    for (let i = 1; i < colors.length; i++) colors[i] = palette[indexAt(i)];
    return colors;
  }

  // Invert each half-index threshold, then check the boundary in the
  // original precision. Adjacent indices can collapse at high gain.
  let start = 1;
  const last = indexAt(65535);
  for (let index = indexAt(1); index < last; index++) {
    const step = (index + 0.5) / 255;
    const estimate = scale === "log"
      ? spectrumLevel(10 ** ((step * 76 - offset) / 20) / 4)
      : Math.round(step * 65535 / LEVEL_SPAN / gain);
    let end = Math.max(start, Math.min(65535, estimate));
    while (end > start && indexAt(end - 1) > index) end--;
    while (end < 65535 && indexAt(end) <= index) end++;
    colors.fill(palette[index], start, end);
    start = end;
  }
  colors.fill(palette[last], start);
  return colors;
}

export function paintSpectrum(pixels: Uint32Array, data: Uint16Array, columns: number,
  colors: Uint32Array, mapping?: ReturnType<typeof displayRows>) {
  if (!mapping) {
    for (let i = 0; i < pixels.length; i++) pixels[i] = colors[data[i]];
    return;
  }
  for (let y = 0; y < mapping.length; y++) {
    const { first, last, mix } = mapping[y];
    const a = first * columns, b = last * columns, output = y * columns;
    if (a === b || mix === 0) {
      for (let x = 0; x < columns; x++) pixels[output + x] = colors[data[a + x]];
    } else if (mix < 0 && last === first + 1) {
      for (let x = 0; x < columns; x++) pixels[output + x] = colors[Math.max(data[a + x], data[b + x])];
    } else if (mix < 0) {
      // Keep narrow peaks when several frequency bands share a pixel.
      for (let x = 0; x < columns; x++) {
        let peak = data[a + x];
        for (let i = a + columns; i <= b; i += columns) peak = Math.max(peak, data[i + x]);
        pixels[output + x] = colors[peak];
      }
    } else {
      for (let x = 0; x < columns; x++) {
        const level = data[a + x];
        const value = level + (data[b + x] - level) * mix;
        // Levels are unsigned 16-bit. Count whole half-steps first so
        // values just below 0.5 round down exactly as in Math.round.
        const halves = (value * 2) | 0;
        pixels[output + x] = colors[(halves + 1) >>> 1];
      }
    }
  }
}
