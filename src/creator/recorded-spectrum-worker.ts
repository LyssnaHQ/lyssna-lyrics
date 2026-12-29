import { ignoreFailure } from "../ignore-failure";
import { copyRecordedStereo, mixRecordedMono, recordedFrames, recordedPeak } from "./recording-pcm";
import { readRecordedTilesByKey, recordedTileBoundsByKey, type RecordingTile } from "./recording-store";
import { decodeRecordingOpus } from "./recording-opus";
import { createSpectrumAnalyser, spectrumLevel, SPECTRUM_WINDOW_SIZE } from "./spectrum-analysis";
import { createVoiceSpectrumAnalyser, VOICE_SPECTRUM_CONTEXT_SECONDS } from "./voice-spectrum";
import { createBeatAnalyser, emptyTempoAnalysis, maximumTempoSeconds, type TempoAnalysis } from "./beat-analysis";
import type { TapFit } from "./beat-tempo";
import { AMPLITUDE_COLUMN, LIVE_TILE_MS, MEASURED_COLUMN, type LiveTile } from "./spectrum-storage";
import { encodeWaveformPeak } from "./waveform-peaks";

type SpectrumRequest = { kind: "spectrum"; uri: string; index: number; columns: number; rows: number; voice?: boolean };
type WaveformRequest = { kind: "waveform"; uri: string; first: number; last: number };
type TempoRequest = { kind: "tempo"; uri: string; duration: number; hint?: TapFit;
  audio?: { mono: Float32Array; sampleRate: number } };
export type RecordedAudioRequest = SpectrumRequest | WaveformRequest | TempoRequest;
export type WaveformTile = { index: number; peaks: Uint16Array };
export type RecordedAudioResponse = { id: number; tile?: LiveTile; waveform?: WaveformTile[]; tempo?: TempoAnalysis; error?: true };

async function tilePcm(tile: RecordingTile, sampleRate: number, signal: AbortSignal) {
  if (!tile.opus) return tile.samples;
  const samples = await decodeRecordingOpus({
    ...tile.opus, bytes: tile.samples as Uint8Array<ArrayBuffer>,
  }, sampleRate).catch(ignoreFailure);
  signal.throwIfAborted();
  return samples;
}

async function generateTile({ uri, index, columns, rows, voice }: SpectrumRequest, signal: AbortSignal): Promise<LiveTile | undefined> {
  const startSecond = index * LIVE_TILE_MS / 1000;
  const endSecond = startSecond + LIVE_TILE_MS / 1000;
  const { sampleRate, tiles } = await readRecordedTilesByKey(uri, Math.max(0, startSecond - 1), endSecond, signal);
  if (!tiles.length) return;

  const context = voice ? Math.ceil(sampleRate * VOICE_SPECTRUM_CONTEXT_SECONDS) : 0;
  const padding = SPECTRUM_WINDOW_SIZE / 2 + context;
  const origin = startSecond * sampleRate - padding;
  const frames = (endSecond - startSecond) * sampleRate;
  const length = frames + padding * 2;
  const left = new Float32Array(length);
  const right = voice ? new Float32Array(length) : left;
  const filled = new Uint8Array(columns);
  // Invert the center formula below. Map each recorded frame range to
  // the columns whose centers it covers, ignoring the window padding.
  const columnAt = (frame: number) => Math.max(0, Math.ceil((frame - padding) * columns / frames - 0.5));
  for (const tile of tiles) {
    const offset = tile.index * sampleRate - origin;
    const samples = await tilePcm(tile, sampleRate, signal);
    if (!samples) continue;
    for (const range of tile.ranges) {
      const first = Math.max(0, range.start, -offset);
      const last = Math.min(sampleRate, range.end, length - offset);
      if (voice) copyRecordedStereo(samples, first, last, left, right, offset);
      else mixRecordedMono(samples, first, last, left, offset);
      if (first < last) filled.fill(AMPLITUDE_COLUMN | MEASURED_COLUMN, columnAt(offset + first), columnAt(offset + last));
    }
  }

  if (!filled.includes(AMPLITUDE_COLUMN | MEASURED_COLUMN)) return;
  const levels = new Uint16Array(columns * rows);
  const amplitudes = new Float32Array(rows);
  const analyse = voice ? createVoiceSpectrumAnalyser(sampleRate, rows) : createSpectrumAnalyser(sampleRate, rows);
  for (let column = 0; column < columns; column++) {
    if (!filled[column]) continue;
    const center = padding + Math.floor((column + 0.5) * frames / columns);
    if (analyse(left, right, center, amplitudes)) {
      for (let row = 0; row < rows; row++) levels[row * columns + column] = spectrumLevel(amplitudes[row]);
    }
  }
  return { uri, index, levels, filled };
}

async function generateWaveform({ uri, first, last }: WaveformRequest, signal: AbortSignal) {
  const { sampleRate, tiles } = await readRecordedTilesByKey(uri, first, last, signal);
  const waveform: WaveformTile[] = [];
  for (const tile of tiles) {
    const samples = await tilePcm(tile, sampleRate, signal);
    if (!samples) continue;
    const peaks = new Uint16Array(64);
    const frames = Math.min(sampleRate, recordedFrames(samples));
    const binFrames = sampleRate / peaks.length;
    for (const range of tile.ranges) {
      const limit = Math.min(range.end, frames);
      for (let frame = Math.max(0, range.start); frame < limit;) {
        const bin = Math.floor(frame / binFrames);
        const end = Math.min(limit, Math.ceil((bin + 1) * binFrames));
        const peak = recordedPeak(samples, frame, end);
        frame = end;
        peaks[bin] = Math.max(peaks[bin], encodeWaveformPeak(peak));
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
  let mono: Float32Array | undefined;
  let unreadableTiles = 0;
  const bounds = await recordedTileBoundsByKey(uri);
  if (!bounds) return emptyTempoAnalysis;
  const end = Math.min(bounds.last + 1, duration > 0 ? Math.ceil(duration / 1000) : Infinity, bounds.first + maximumTempoSeconds);
  for (let second = bounds.first; second < end; second += 12) {
    signal.throwIfAborted();
    const { sampleRate, tiles } = await readRecordedTilesByKey(uri, second, Math.min(second + 11, end - 1), signal);
    if (!tiles.length) continue;
    analyser ??= createBeatAnalyser(sampleRate);
    // The analyser consumes each range synchronously. Refill the same
    // second of scratch audio across database batches at this rate.
    if (mono?.length !== sampleRate) mono = new Float32Array(sampleRate);
    for (const tile of tiles.sort((a, b) => a.index - b.index)) {
      signal.throwIfAborted();
      const pcm = await tilePcm(tile, sampleRate, signal);
      if (!pcm) { unreadableTiles++; continue; }
      const frames = Math.min(sampleRate, recordedFrames(pcm));
      for (const range of tile.ranges) {
        const start = Math.max(0, range.start);
        const end = Math.min(frames, range.end);
        if (start >= end) continue;
        mixRecordedMono(pcm, start, end, mono);
        analyser.add(start === 0 && end === mono.length ? mono : mono.subarray(start, end), tile.index * sampleRate + start);
      }
    }
  }
  signal.throwIfAborted();
  return { ...(analyser?.find(hint) ?? emptyTempoAnalysis), unreadableTiles };
}

// A lane can serve several windows. Cancel only the job whose reader
// went away, even when its database read or codec is still pending.
const jobs = new Map<number, AbortController>();
self.onmessage = async ({ data }: MessageEvent<(RecordedAudioRequest | { kind: "cancel" }) & { id: number }>) => {
  const { id } = data;
  if (data.kind === "cancel") { jobs.get(id)?.abort(); return; }
  const controller = new AbortController();
  const { signal } = controller;
  jobs.set(id, controller);
  try {
    if (data.kind === "tempo") {
      const tempo = await findTempos(data, signal);
      if (!signal.aborted) self.postMessage({ id, tempo } satisfies RecordedAudioResponse);
    } else if (data.kind === "waveform") {
      const waveform = await generateWaveform(data, signal);
      self.postMessage({ id, waveform } satisfies RecordedAudioResponse, {
        transfer: waveform.map(({ peaks }) => peaks.buffer),
      });
    } else {
      const tile = await generateTile(data, signal);
      self.postMessage({ id, tile } satisfies RecordedAudioResponse, {
        transfer: tile ? [tile.levels.buffer, tile.filled.buffer] as ArrayBuffer[] : [],
      });
    }
  } catch {
    if (!signal.aborted) self.postMessage({ id, error: true } satisfies RecordedAudioResponse);
  } finally {
    jobs.delete(id);
  }
};
