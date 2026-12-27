import { clamp01 } from "../unit-interval";

const peakResolution = 65_534;

// Zero marks uncaptured audio. Silence from a real recording is stored as one.
export function encodeWaveformPeak(amplitude: number) {
  return 1 + Math.round(clamp01(amplitude) * peakResolution);
}

// Locate the 97th percentile by counting the high byte first, then only
// the low bytes in the selected range. Skip gaps and recorded silence.
function typicalPeak(peaks: Uint16Array) {
  const bins = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < peaks.length; i++) {
    const peak = peaks[i];
    if (peak > 1) {
      bins[peak >>> 8]++;
      count++;
    }
  }
  if (!count) return 1;
  let rank = Math.floor((count - 1) * 0.97);
  let high = 0;
  while (rank >= bins[high]) rank -= bins[high++];
  bins.fill(0);
  for (let i = 0; i < peaks.length; i++) {
    const peak = peaks[i];
    if (peak > 1 && (peak >>> 8) === high) bins[peak & 255]++;
  }
  let low = 0;
  while (rank >= bins[low]) rank -= bins[low++];
  return (high << 8) + low;
}

export function displayWaveformPeaks(peaks: Uint16Array) {
  const typicalMaximum = typicalPeak(peaks);
  // Ignore isolated transients when setting the scale, with a floor for near silence.
  const reference = Math.max(encodeWaveformPeak(0.01), typicalMaximum) - 1;
  const result = new Uint8Array(peaks.length);
  for (let i = 0; i < peaks.length; i++) {
    const peak = peaks[i];
    if (!peak) continue;
    const level = Math.min(1, 0.9 * ((peak - 1) / reference) ** 0.7);
    result[i] = 1 + Math.round(254 * level);
  }
  return result;
}
