import { spectrumFrequencyPosition, voiceSpectrumFrequencyPosition } from "./spectrum-analysis.js";
import type { TimingAssistance } from "./timing-assistance";

export type TimingSpectrumTile = {
  index: number;
  data: Uint16Array;
  columns: number;
  rows: number;
  filled?: Uint8Array;
  revision?: number;
};

const STEP_MS = 8;
const RADIUS_MS = 120;
const WINDOW = 3;
const SLICES = WINDOW * 2 + 1;
const BANDS = 16;
const SAMPLES_PER_BAND = 3;

const frequencyRows = (position: (hz: number) => number) => Array.from(
  { length: BANDS * SAMPLES_PER_BAND },
  (_, index) => 1 - position(200 * 25 ** ((index + 0.5) / (BANDS * SAMPLES_PER_BAND))),
);
const fullRows = frequencyRows(spectrumFrequencyPosition);
const voiceRows = frequencyRows(voiceSpectrumFrequencyPosition);

// Read three pairs from the ring, starting closest to the center.
function scoreWindow(bands: Float32Array, newest: number, ending: boolean) {
  const at = (offset: number) => ((newest - WINDOW + offset) % SLICES) * BANDS;
  const left1 = at(-1), left2 = at(-2), left3 = at(-3);
  const right1 = at(1), right2 = at(2), right3 = at(3);
  let change = 0, opposite = 0;
  for (let band = 0; band < BANDS; band++) {
    const delta = (bands[right1 + band] - bands[left1 + band])
      + (bands[right2 + band] - bands[left2 + band])
      + (bands[right3 + band] - bands[left3 + band]);
    const directional = ending ? -delta : delta;
    change += Math.max(0, directional);
    opposite += Math.max(0, -directional);
  }
  return (change - 0.5 * opposite) / (WINDOW * BANDS);
}

/** Find a nearby rise or fall in vocal-band energy in the loaded audio. */
export function assistSpectrumTiming(
  tiles: readonly TimingSpectrumTile[], tileMs: number, target: number, ending: boolean, voice: boolean,
  { softness, accuracy }: TimingAssistance,
): number | undefined {
  if (!tiles.length || softness === 100) return;
  const positions = voice ? voiceRows : fullRows;
  const first = Math.ceil((target - RADIUS_MS) / STEP_MS);
  const last = Math.floor((target + RADIUS_MS) / STEP_MS);
  const count = last - first + 1;
  const flank = WINDOW + 1;
  const slices = count + flank * 2;
  const bands = new Float32Array(SLICES * BANDS);
  const scores = new Float32Array(count + 2);
  let run = 0;
  const rows = new Uint32Array(positions.length);
  let tile: TimingSpectrumTile | undefined;
  let tileIndex = -1;
  for (let index = 0; index < slices; index++) {
    const ms = (first - flank + index) * STEP_MS;
    const next = Math.floor(ms / tileMs);
    if (tileIndex !== next) {
      tileIndex = next;
      tile = tiles.find(each => each.index === next);
      if (tile) {
        for (let i = 0; i < positions.length; i++)
          rows[i] = Math.floor(positions[i] * tile.rows) * tile.columns;
      }
    }
    if (!tile) { run = 0; continue; }
    const column = Math.floor((ms - tileIndex * tileMs) * tile.columns / tileMs);
    if (tile.filled && !tile.filled[column]) { run = 0; continue; }
    const offset = (index % SLICES) * BANDS;
    const data = tile.data;
    const scale = 65535 * SAMPLES_PER_BAND;
    for (let band = 0; band < BANDS; band++) {
      const sample = band * SAMPLES_PER_BAND;
      // Match the float rounding of each of the three band samples.
      let level = Math.fround(data[rows[sample] + column] / scale);
      level = Math.fround(level + data[rows[sample + 1] + column] / scale);
      bands[offset + band] = level + data[rows[sample + 2] + column] / scale;
    }
    // A gap invalidates every window containing that slice.
    if (++run >= SLICES) scores[index - SLICES + 1] = scoreWindow(bands, index, ending);
  }

  const threshold = 0.008 + 0.035 * accuracy / 100;
  let bestScore = 0;
  let bestTime: number | undefined;
  for (let index = 1; index <= count; index++) {
    const score = scores[index];
    if (score < threshold || score < scores[index - 1] || score < scores[index + 1]) continue;
    const time = (first + index - 1) * STEP_MS;
    const weighted = score / (1 + Math.abs(time - target) / 64);
    if (weighted > bestScore) {
      bestScore = weighted;
      bestTime = time;
    }
  }
  return bestTime === undefined ? undefined : target + (bestTime - target) * (1 - softness / 100);
}
