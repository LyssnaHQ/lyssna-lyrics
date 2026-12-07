import { readRecordedTiles } from "./captured-replay";
import { decodeRecordingOpus } from "./recording-opus";
import { createSpectrumAnalyser, spectrumLevel, SPECTRUM_WINDOW_SIZE } from "./spectrum-analysis.js";
import { AMPLITUDE_COLUMN, LIVE_TILE_MS, MEASURED_COLUMN, type LiveTile } from "./spectrum-storage";

export type SpectrumRequest = { id: number; uri: string; index: number; columns: number; rows: number };
export type SpectrumResponse = { id: number; tile?: LiveTile; error?: true };

async function generateTile({ uri, index, columns, rows }: SpectrumRequest): Promise<LiveTile | undefined> {
  const startSecond = index * LIVE_TILE_MS / 1000;
  const endSecond = startSecond + LIVE_TILE_MS / 1000;
  const { sampleRate, tiles } = await readRecordedTiles(uri, Math.max(0, startSecond - 1), endSecond);
  if (!tiles.length) return;

  const padding = SPECTRUM_WINDOW_SIZE / 2;
  const origin = startSecond * sampleRate - padding;
  const length = (endSecond - startSecond) * sampleRate + padding * 2;
  const mono = new Float32Array(length);
  const covered = new Uint8Array(length);
  for (const tile of tiles) {
    const offset = tile.index * sampleRate - origin;
    const samples = tile.opus
      ? await decodeRecordingOpus({ ...tile.opus, bytes: (tile.samples as Uint8Array).slice() }, sampleRate).catch(() => undefined)
      : tile.samples;
    if (!samples) continue;
    for (const range of tile.ranges) {
      const first = Math.max(0, range.start, -offset);
      const last = Math.min(sampleRate, range.end, length - offset);
      for (let frame = first; frame < last; frame++) {
        if (samples instanceof Int16Array) {
          mono[offset + frame] = (samples[frame * 2] + samples[frame * 2 + 1]) / 65_536;
        } else {
          const at = frame * 6;
          const left = (samples[at] << 8 | samples[at + 1] << 16 | samples[at + 2] << 24) >> 8;
          const right = (samples[at + 3] << 8 | samples[at + 4] << 16 | samples[at + 5] << 24) >> 8;
          mono[offset + frame] = (left + right) / 16_777_216;
        }
      }
      if (first < last) covered.fill(1, offset + first, offset + last);
    }
  }

  const levels = new Uint16Array(columns * rows);
  const filled = new Uint8Array(columns);
  const amplitudes = new Float32Array(rows);
  const analyse = createSpectrumAnalyser(sampleRate, rows);
  let hasAudio = false;
  for (let column = 0; column < columns; column++) {
    const center = padding + Math.floor((column + 0.5) * (length - padding * 2) / columns);
    if (!covered[center]) continue;
    analyse(mono, mono, center, amplitudes);
    for (let row = 0; row < rows; row++) levels[row * columns + column] = spectrumLevel(amplitudes[row]);
    filled[column] = AMPLITUDE_COLUMN | MEASURED_COLUMN;
    hasAudio = true;
  }
  if (hasAudio) return { uri, index, levels, filled };
}

self.onmessage = async ({ data }: MessageEvent<SpectrumRequest>) => {
  const { id } = data;
  try {
    const tile = await generateTile(data);
    self.postMessage({ id, tile } satisfies SpectrumResponse, {
      transfer: tile ? [tile.levels.buffer, tile.filled.buffer] as ArrayBuffer[] : [],
    });
  } catch {
    self.postMessage({ id, error: true } satisfies SpectrumResponse);
  }
};
