import { resolveRecording } from "./recording-identity";
import { decodeRecordingOpus } from "./recording-opus";
import { copyRecordedStereo } from "./recording-pcm";
import { readRecordedTilesByKey } from "./recording-store";
import { channels } from "./recording-tiles";
import { unrecordedRanges, type TileTiming } from "./recording-timeline";

function recordingClip<T extends TileTiming>(tiles: T[], first: number, end: number, sampleRate: number) {
  if (end <= first) return;

  // The store returns one tile per second, but mixed PCM and Opus can
  // arrive out of order. Place each part in playback order as we check it.
  const firstSecond = Math.floor(first / sampleRate);
  const count = Math.ceil(end / sampleRate) - firstSecond;
  if (tiles.length < count) return;
  const parts = [];
  let covered = 0;
  for (const tile of tiles) {
    const offset = tile.index * sampleRate;
    const start = Math.max(0, first - offset);
    const stop = Math.min(sampleRate, end - offset);
    if (stop <= start) continue;
    const range = tile.ranges[0];
    if (!range || range.start > start || (range.end < stop && unrecordedRanges(tile.ranges, start, stop).length)) return;
    parts[tile.index - firstSecond] = { tile, start, stop };
    covered++;
  }
  if (covered === count) return parts;
}

export async function readRecordedClip(context: AudioContext, uri: string, fromMs: number, toMs: number, current: () => boolean) {
  const key = await resolveRecording(uri);
  if (!current()) return;
  // IndexedDB includes both bounds. The clip ends before the sample at toMs.
  const { version, sampleRate, tiles } = await readRecordedTilesByKey(key, Math.floor(fromMs / 1000), Math.ceil(toMs / 1000) - 1);
  if (!tiles.length || !current()) return;
  const first = Math.round(fromMs * sampleRate / 1000);
  const end = Math.round(toMs * sampleRate / 1000);
  const parts = recordingClip(tiles, first, end, sampleRate);
  if (!parts) return;

  const buffer = context.createBuffer(channels, end - first, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (const { tile, start, stop } of parts) {
    const samples = tile.opus ? await decodeRecordingOpus({ ...tile.opus, bytes: tile.samples as Uint8Array<ArrayBuffer> }, sampleRate) : tile.samples;
    if (!current()) return;
    copyRecordedStereo(samples, start, stop, left, right, tile.index * sampleRate - first);
  }
  return { buffer, version };
}
