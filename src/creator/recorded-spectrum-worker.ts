import { readRecordedTiles } from "./captured-replay";
import { decodeRecordingOpus } from "./recording-opus";
import { createSpectrumAnalyser, spectrumLevel, SPECTRUM_WINDOW_SIZE } from "./spectrum-analysis.js";
import { AMPLITUDE_COLUMN, LIVE_TILE_MS, MEASURED_COLUMN, type LiveTile } from "./spectrum-storage";

type SpectrumRequest = { kind: "spectrum"; uri: string; index: number; columns: number; rows: number };
type WaveformRequest = { kind: "waveform"; uri: string; first: number; last: number };
export type RecordedAudioRequest = SpectrumRequest | WaveformRequest;
export type WaveformTile = { index: number; peaks: Uint8Array };
export type RecordedAudioResponse = { id: number; tile?: LiveTile; waveform?: WaveformTile[]; error?: true };
type RecordedTile = Awaited<ReturnType<typeof readRecordedTiles>>["tiles"][number];

function tilePcm(tile: RecordedTile, sampleRate: number) {
  return tile.opus
    ? decodeRecordingOpus({ ...tile.opus, bytes: (tile.samples as Uint8Array).slice() }, sampleRate).catch(() => undefined)
    : tile.samples;
}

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
    const samples = await tilePcm(tile, sampleRate);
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

async function generateWaveform({ uri, first, last }: WaveformRequest) {
  const { sampleRate, tiles } = await readRecordedTiles(uri, first, last);
  const waveform: WaveformTile[] = [];
  for (const tile of tiles) {
    const samples = await tilePcm(tile, sampleRate);
    if (!samples) continue;
    const peaks = new Uint8Array(64);
    const pcm24 = samples instanceof Uint8Array
      ? new DataView(samples.buffer, samples.byteOffset, samples.byteLength) : undefined;
    const frames = Math.min(sampleRate, Math.floor(samples.length / (pcm24 ? 6 : 2)));
    const binFrames = sampleRate / peaks.length;
    for (const range of tile.ranges) {
      const limit = Math.min(range.end, frames);
      for (let frame = Math.max(0, range.start); frame < limit;) {
        const bin = Math.floor(frame / binFrames);
        const end = Math.min(limit, Math.ceil((bin + 1) * binFrames));
        let peak = 0;
        for (; frame < end; frame++) {
          const left = pcm24 ? pcm24.getInt16(frame * 6 + 1, true) : samples[frame * 2];
          const right = pcm24 ? pcm24.getInt16(frame * 6 + 4, true) : samples[frame * 2 + 1];
          peak = Math.max(peak, Math.abs(left), Math.abs(right));
        }
        // Zero denotes audio that has not been recorded, including inside partial tiles.
        peaks[bin] = Math.max(peaks[bin], 1 + Math.round(254 * peak / 32_768));
      }
    }
    waveform.push({ index: tile.index, peaks });
  }
  return waveform;
}

self.onmessage = async ({ data }: MessageEvent<RecordedAudioRequest & { id: number }>) => {
  const { id } = data;
  try {
    if (data.kind === "waveform") {
      const waveform = await generateWaveform(data);
      self.postMessage({ id, waveform } satisfies RecordedAudioResponse, { transfer: waveform.map(({ peaks }) => peaks.buffer) });
      return;
    }
    const tile = await generateTile(data);
    self.postMessage({ id, tile } satisfies RecordedAudioResponse, {
      transfer: tile ? [tile.levels.buffer, tile.filled.buffer] as ArrayBuffer[] : [],
    });
  } catch {
    self.postMessage({ id, error: true } satisfies RecordedAudioResponse);
  }
};
