const peakResolution = 65_534;

// Zero marks uncaptured audio. Silence from a real recording is stored as one.
export function encodeWaveformPeak(amplitude: number) {
  return 1 + Math.round(Math.min(1, Math.max(0, amplitude)) * peakResolution);
}

export function displayWaveformPeaks(peaks: Uint16Array) {
  const audible = peaks.filter((peak) => peak > 1).sort();
  const typicalMaximum = audible[Math.floor((audible.length - 1) * 0.97)] ?? 1;
  // Ignore isolated transients when setting the scale, with a floor for near silence.
  const reference = Math.max(encodeWaveformPeak(0.01), typicalMaximum) - 1;
  return Uint8Array.from(peaks, (peak) => {
    if (!peak) return 0;
    const level = Math.min(1, 0.9 * ((peak - 1) / reference) ** 0.7);
    return 1 + Math.round(254 * level);
  });
}
