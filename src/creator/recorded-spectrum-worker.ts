import { readRecordedTiles, recordedTileBounds } from "./captured-replay";
import { decodeRecordingOpus } from "./recording-opus";
import { createSpectrumAnalyser, createVoiceSpectrumAnalyser, spectrumLevel, SPECTRUM_WINDOW_SIZE,
  VOICE_SPECTRUM_CONTEXT_SECONDS } from "./spectrum-analysis.js";
import { createBeatAnalyser, emptyTempoAnalysis, maximumTempoSeconds, type TempoAnalysis } from "./beat-analysis";
import type { TapFit } from "./beat-tempo";
import { AMPLITUDE_COLUMN, LIVE_TILE_MS, MEASURED_COLUMN, type LiveTile } from "./spectrum-storage";

type SpectrumRequest = { kind: "spectrum"; uri: string; index: number; columns: number; rows: number; voice?: boolean };
type WaveformRequest = { kind: "waveform"; uri: string; first: number; last: number };
type TempoRequest = { kind: "tempo"; uri: string; duration: number; hint?: TapFit;
  audio?: { mono: Float32Array; sampleRate: number } };
export type RecordedAudioRequest = SpectrumRequest | WaveformRequest | TempoRequest;
export type WaveformTile = { index: number; peaks: Uint8Array };
export type RecordedAudioResponse = { id: number; tile?: LiveTile; waveform?: WaveformTile[]; tempo?: TempoAnalysis; error?: true };
type RecordedTile = Awaited<ReturnType<typeof readRecordedTiles>>["tiles"][number];

function tilePcm(tile: RecordedTile, sampleRate: number) {
  return tile.opus
    ? decodeRecordingOpus({ ...tile.opus, bytes: (tile.samples as Uint8Array).slice() }, sampleRate).catch(() => undefined)
    : tile.samples;
}

function sampleAt(samples: Int16Array | Uint8Array, frame: number, channel: number) {
  if (samples instanceof Int16Array) return samples[frame * 2 + channel] / 32_768;
  const at = frame * 6 + channel * 3;
  return ((samples[at] << 8 | samples[at + 1] << 16 | samples[at + 2] << 24) >> 8) / 8_388_608;
}

async function generateTile({ uri, index, columns, rows, voice }: SpectrumRequest): Promise<LiveTile | undefined> {
  const startSecond = index * LIVE_TILE_MS / 1000;
  const endSecond = startSecond + LIVE_TILE_MS / 1000;
  const { sampleRate, tiles } = await readRecordedTiles(uri, Math.max(0, startSecond - 1), endSecond);
  if (!tiles.length) return;

  const context = voice ? Math.ceil(sampleRate * VOICE_SPECTRUM_CONTEXT_SECONDS) : 0;
  const padding = SPECTRUM_WINDOW_SIZE / 2 + context;
  const origin = startSecond * sampleRate - padding;
  const length = (endSecond - startSecond) * sampleRate + padding * 2;
  const left = new Float32Array(length);
  const right = voice ? new Float32Array(length) : left;
  const covered = new Uint8Array(length);
  for (const tile of tiles) {
    const offset = tile.index * sampleRate - origin;
    const samples = await tilePcm(tile, sampleRate);
    if (!samples) continue;
    for (const range of tile.ranges) {
      const first = Math.max(0, range.start, -offset);
      const last = Math.min(sampleRate, range.end, length - offset);
      for (let frame = first; frame < last; frame++) {
        const a = sampleAt(samples, frame, 0);
        const b = sampleAt(samples, frame, 1);
        left[offset + frame] = voice ? a : (a + b) / 2;
        if (voice) right[offset + frame] = b;
      }
      if (first < last) covered.fill(1, offset + first, offset + last);
    }
  }

  const levels = new Uint16Array(columns * rows);
  const filled = new Uint8Array(columns);
  const amplitudes = new Float32Array(rows);
  const analyse = voice ? createVoiceSpectrumAnalyser(sampleRate, rows) : createSpectrumAnalyser(sampleRate, rows);
  let hasAudio = false;
  for (let column = 0; column < columns; column++) {
    const center = padding + Math.floor((column + 0.5) * (length - padding * 2) / columns);
    if (!covered[center]) continue;
    analyse(left, right, center, amplitudes);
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

async function findTempos({ uri, duration, hint, audio }: TempoRequest, signal: AbortSignal): Promise<TempoAnalysis> {
  if (audio) {
    const analyser = createBeatAnalyser(audio.sampleRate);
    const chunk = Math.round(audio.sampleRate * 10);
    for (let frame = 0; frame < audio.mono.length; frame += chunk) {
      signal.throwIfAborted();
      analyser.add(audio.mono.subarray(frame, frame + chunk), frame);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    return analyser.find(hint);
  }
  let analyser: ReturnType<typeof createBeatAnalyser> | undefined;
  let unreadableTiles = 0;
  const bounds = await recordedTileBounds(uri);
  if (!bounds) return emptyTempoAnalysis;
  const end = Math.min(bounds.last + 1, duration > 0 ? Math.ceil(duration / 1000) : Infinity, bounds.first + maximumTempoSeconds);
  for (let second = bounds.first; second < end; second += 12) {
    signal.throwIfAborted();
    const { sampleRate, tiles } = await readRecordedTiles(uri, second, Math.min(second + 11, end - 1));
    if (!tiles.length) continue;
    analyser ??= createBeatAnalyser(sampleRate);
    const mono = new Float32Array(sampleRate);
    for (const tile of tiles.sort((a, b) => a.index - b.index)) {
      signal.throwIfAborted();
      const pcm = await tilePcm(tile, sampleRate);
      if (!pcm) { unreadableTiles++; continue; }
      const frames = Math.min(sampleRate, Math.floor(pcm.length / (pcm instanceof Int16Array ? 2 : 6)));
      for (const range of tile.ranges) {
        const start = Math.max(0, range.start);
        const end = Math.min(frames, range.end);
        for (let frame = start; frame < end; frame++) mono[frame] = (sampleAt(pcm, frame, 0) + sampleAt(pcm, frame, 1)) / 2;
        analyser.add(mono.subarray(start, end), tile.index * sampleRate + start);
      }
    }
  }
  signal.throwIfAborted();
  return { ...(analyser?.find(hint) ?? emptyTempoAnalysis), unreadableTiles };
}

const tempoJobs = new Map<number, AbortController>();
self.onmessage = async ({ data }: MessageEvent<(RecordedAudioRequest | { kind: "cancel" }) & { id: number }>) => {
  const { id } = data;
  if (data.kind === "cancel") { tempoJobs.get(id)?.abort(); return; }
  try {
    if (data.kind === "tempo") {
      const controller = new AbortController();
      tempoJobs.set(id, controller);
      try {
        const tempo = await findTempos(data, controller.signal);
        if (!controller.signal.aborted) self.postMessage({ id, tempo } satisfies RecordedAudioResponse);
      } finally { tempoJobs.delete(id); }
      return;
    }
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
