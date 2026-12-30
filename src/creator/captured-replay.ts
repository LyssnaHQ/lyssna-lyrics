import { ignoreFailure } from "../ignore-failure";
import { onAbort } from "../listen";
import { packLegacyPcm, pcm24Bytes } from "./pcm24";
import { checkV4Gaps } from "./recording-seal";
import { channels } from "./recording-tiles";
import {
  deleteRecordingEntries, openRecording, opusUri, recordingLocation, recordingWrite, tileBytes,
  readTileSets, readTileTimings, recordedTileBoundsByKey, tileRange, tileReader, trackCoverage, trackRecords,
} from "./recording-store";
import { requestResult } from "../indexed-db";
import { forgetRecording, indexRecording, resolveRecording } from "./recording-identity";
import { decodeRecordingOpus, opusSampleRate } from "./recording-opus";
import { createRecordingWriter, savedAudioCleared, savedAudioUpdated, type RecordingUpdate } from "./recording-writer";
import { repairRecordingClicks } from "./recording-declick";
import { pcmWavHeader } from "./pcm-wav";
import {
  combineTiles, couldBeComplete, indexTiles,
  nearestRecordingRange, partialSpans, recordingTimeline, unrecordedRanges, v4HeadMs, v4TailMs, type Range,
} from "./recording-timeline";
import {
  hasVerifiedSeal, legacySampleRate, publicUri, recordingInventory, recordingUri, recordingVersions,
  type RecordingCoverage, type RecordingVersion, type TrackRecording,
} from "./recording-inventory";

export { couldBeComplete } from "./recording-timeline";
export type { RecordedSongInfo, RecordingCoverage, RecordingVersion } from "./recording-inventory";
export { savedAudioCleared, savedAudioUpdated, type RecordingPass, type RecordingUpdate, type ReplayPacket } from "./recording-writer";

export type SavedRecording = { version: RecordingVersion; blob: Blob; startMs: number; endMs: number; full: boolean };

export function recordingPercent(saved: RecordingCoverage | undefined, duration: number, full: boolean) {
  if (!saved?.frames || duration <= 0) return;
  return full || saved.sealed ? 100 : Math.max(1, Math.min(99, Math.round(100 * saved.frames / (duration * saved.sampleRate / 1000))));
}

export function previousPercent(saved: RecordingCoverage | undefined, duration: number) {
  if (!saved?.legacy || saved.sealed) return;
  return saved.legacy.sealed ? 100 : recordingPercent(saved.legacy, duration, false);
}

export function recordingLabel(percent: number, legacy?: number) {
  return legacy === undefined ? percent + "%" : percent + "% / " + legacy + "%";
}

async function recheckV4(db: IDBDatabase, key: string) {
  const { transaction, done, tracks, tiles } = recordingWrite(db);
  try {
    const record = await requestResult<TrackRecording | undefined>(tracks.get(key));
    if (record?.version === 4 && !record.checkedGaps) {
      const seconds = await checkV4Gaps(tiles, tracks, record);
      await done;
      if (typeof window !== "undefined") {
        const detail: RecordingUpdate = { uri: publicUri(key), version: 4, frames: record.frames, seconds,
          duration: record.duration, sampleRate: record.sampleRate ?? legacySampleRate, sealed: record.sealed };
        indexRecording({ key: detail.uri, duration: detail.duration, isrc: record.isrc, coverage: detail });
        window.dispatchEvent(new CustomEvent(savedAudioUpdated, { detail }));
      }
    } else await done;
    return record;
  } catch (error) {
    try { transaction.abort(); } catch { /* Already aborted. */ }
    await done.catch(ignoreFailure);
    throw error;
  }
}

export async function recordedCoverage(requested: string, latest = false, wait?: "live" | "background"): Promise<RecordingCoverage | undefined> {
  const uri = await resolveRecording(requested, undefined, wait);
  const db = await openRecording();
  const store = db.transaction("tracks").objectStore("tracks");
  const { key, legacy, raw: stored, compact } = await recordingLocation(store, uri, latest);
  const raw = stored?.version === 4 && !stored.checkedGaps ? await recheckV4(db, key) : stored;
  if (raw || compact) return { legacy, ...trackCoverage(requested, raw, compact) };
}

export async function recordedTileBounds(uri: string) {
  return recordedTileBoundsByKey(await resolveRecording(uri));
}

export async function recordedTracksByKey(requireGapCheck = false) {
  return recordingInventory(await trackRecords(), requireGapCheck);
}

// Only ordered views and alias registration need most recent first.
export async function listRecordedTracks(requireGapCheck = false) {
  const tracks = await recordedTracksByKey(requireGapCheck);
  return [...tracks.values()].sort((a, b) => b.savedAt - a.savedAt);
}

// Older recordings have coverage but no byte counts. Backfill once and
// commit the size alongside the record so future views only read metadata.
async function indexRecordingBytes(uri: string) {
  const { done, tracks, tiles } = recordingWrite(await openRecording());
  let bytes = 0;
  const record = tracks.get(uri);
  record.onsuccess = () => {
    const track: TrackRecording | undefined = record.result;
    if (!track) return;
    if (track.bytes !== undefined) { bytes = track.bytes; return; }
    const request = tiles.openCursor(tileRange(uri));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { tracks.put({ ...track, bytes }); return; }
      bytes += tileBytes(cursor.value);
      cursor.continue();
    };
  };
  await done;
  return bytes;
}

export async function savedAudioBytes() {
  const records = await trackRecords();
  let bytes = 0;
  for (const track of records) bytes += track.bytes ?? (track.frames ? await indexRecordingBytes(track.uri) : 0);
  return bytes;
}

export async function clearRecordedAudio() {
  const { done, tracks, tiles } = recordingWrite(await openRecording());
  tiles.clear();
  tracks.clear();
  await done;
  forgetRecording();
  window.dispatchEvent(new Event(savedAudioCleared));
}

export async function clearV1RecordedAudio() {
  const write = recordingWrite(await openRecording());
  let old: string[] = [];
  const request = write.tracks.getAll() as IDBRequest<TrackRecording[]>;
  request.onsuccess = () => {
    const records = request.result;
    const versions = recordingVersions(records);
    const uris = new Set(records.map((record) => recordingUri(record.uri)));
    old = [...uris].filter((uri) => !versions.has(uri));
    for (const uri of old) deleteRecordingEntries(write, uri);
  };
  await write.done;
  for (const uri of old) {
    for (const detail of forgetRecording(uri)) window.dispatchEvent(new CustomEvent(savedAudioCleared, { detail }));
  }
}

export function createCapturedReplay(...callbacks: Parameters<typeof createRecordingWriter>) {
  const writer = createRecordingWriter(...callbacks);
  return {
    ...writer,
    async read(uri: string, positionMs: number, duration: number, completeOnly = false) {
      await writer.flush();
      return readRecording(uri, positionMs, duration, completeOnly);
    },
    missing: missingRecordingRanges,
  };
}

// Read metadata and tiles from one snapshot. Pending V4 repairs need a
// separate write transaction and can change which version we should play.
async function recordingSnapshot(uri: string, duration: number, metadata: "raw" | "all", latest = false) {
  const resolved = await resolveRecording(uri, duration, latest ? "live" : undefined);
  const db = await openRecording();
  const read = async () => {
    const { tracks, tiles } = tileReader(db);
    const location = await recordingLocation(tracks, resolved, latest, metadata);
    return { tileStore: tiles, ...location };
  };
  const snapshot = await read();
  const { current } = snapshot;
  if (current?.version !== 4 || current.checkedGaps) return snapshot;
  await recheckV4(db, current.uri);
  return read();
}

async function readRecordingLayout(uri: string, duration: number) {
  const { tileStore, key, raw: track } = await recordingSnapshot(uri, duration, "raw");
  // If the format is unknown, the presence of Opus tiles determines the version.
  const [rawTiles, encodedTiles] = await readTileSets(tileStore, key, track?.frames && track.version ? track.sampleRate : undefined);
  const sampleRate = track?.frames || !encodedTiles.length ? track?.sampleRate ?? legacySampleRate : opusSampleRate;
  const version: RecordingVersion = track?.version ?? (encodedTiles.length ? 3 : 1);
  const byIndex = indexTiles(rawTiles, encodedTiles, sampleRate);
  if (byIndex.size === 0) return;
  const tiles = [...byIndex.values()];
  const bytesPerSample = tiles.some(({ samples }) => samples instanceof Uint8Array) ? pcm24Bytes : 2;
  const bytesPerFrame = channels * bytesPerSample;
  if (hasVerifiedSeal(track) && track?.duration) duration = track.duration;
  const total = Math.min(Math.ceil(duration * sampleRate / 1000), Math.floor((0xffffffff - 36) / bytesPerFrame));
  const v4 = key.startsWith("v4:");
  const { timeline, full } = recordingTimeline(tiles, sampleRate, total, duration, v4);
  return { version, byIndex, sampleRate, bytesPerSample, bytesPerFrame, total, timeline, full, v4 };
}

async function readRecordingTiming(uri: string, duration: number, signal?: AbortSignal, latest = false) {
  signal?.throwIfAborted();
  const { tileStore, key, raw, compact } = await recordingSnapshot(uri, duration, "all", latest);
  signal?.throwIfAborted();
  const abort = () => {
    try { tileStore.transaction.abort(); } catch { /* The transaction already finished. */ }
  };
  const removeAbort = onAbort(signal, abort);
  try {
    if (hasVerifiedSeal(raw) || hasVerifiedSeal(compact)) return { full: true } as const;
    const sampleRate = raw?.frames ? raw.sampleRate ?? legacySampleRate : compact?.sampleRate ?? raw?.sampleRate ?? legacySampleRate;
    const total = Math.ceil(duration * sampleRate / 1000);
    const timeline = !compact && raw && partialSpans(raw, duration);
    if (timeline) return { timeline, total, sampleRate, full: false } as const;
    // Scan one tile at a time and retain only timing ranges, never the audio buffers.
    const [rawTiles, encodedTiles] = await Promise.all([
      readTileTimings(tileStore, key),
      sampleRate === opusSampleRate ? readTileTimings(tileStore, opusUri(key)) : [],
    ]);
    const tiles = combineTiles(rawTiles, encodedTiles, sampleRate);
    if (!tiles.length) return;
    return { ...recordingTimeline(tiles, sampleRate, total, duration, key.startsWith("v4:")), total, sampleRate };
  } finally {
    removeAbort();
  }
}

const endingLeadInMs = 3000;
export type RecordingGap = { start: number; end: number; seek: number; ending: boolean };

async function missingRecordingRanges(uri: string, duration: number, signal: AbortSignal): Promise<RecordingGap[]> {
  const layout = await readRecordingTiming(uri, duration, signal, true);
  if (!layout || layout.full) return [];
  const { timeline, total, sampleRate } = layout;
  const gaps = unrecordedRanges(timeline, 0, total);
  const significant = gaps.filter(({ start, end }) => (start > 0 && end < total) ||
    end - start > Math.round(sampleRate * (start === 0 ? v4HeadMs : v4TailMs) / 1000));
  const candidates = significant.length ? significant : gaps;
  return candidates.map(({ start, end }) => {
    const startMs = start * 1000 / sampleRate;
    // Replay the last three seconds for a missing ending. For larger gaps
    // keep a second of recorded audio ahead of the gap for alignment.
    const endMs = end * 1000 / sampleRate;
    const ending = duration - endMs <= endingLeadInMs;
    const seek = Math.min(startMs - 1000, duration - endingLeadInMs);
    return { start: startMs, end: endMs, ending, seek: Math.max(0, seek) };
  });
}

export async function isRecordingComplete(uri: string, duration: number, latest = false) {
  const coverage = await recordedCoverage(uri, latest);
  if (coverage?.sealed) return true;
  if (latest) return false;
  if (!coverage || !couldBeComplete(coverage.frames, duration, coverage.sampleRate)) return false;
  return (await readRecordingTiming(uri, duration, undefined, latest))?.full ?? false;
}

async function readRecording(uri: string, positionMs: number, duration: number, completeOnly: boolean, includeGaps = false): Promise<SavedRecording | undefined> {
  const layout = await readRecordingLayout(uri, duration);
  if (!layout) return;
  const { byIndex, sampleRate, bytesPerSample, bytesPerFrame, total, timeline, full, v4 } = layout;
  if (completeOnly && !full) return;
  const position = Math.round(positionMs * sampleRate / 1000);
  const selected = full ? { start: 0, end: total }
    : includeGaps && timeline.length ? { start: timeline[0].start, end: timeline.at(-1)!.end }
    : nearestRecordingRange(timeline, position, sampleRate, v4);
  if (!selected) return;

  const { start, end } = selected;
  // getAll gives this read private buffers. Legacy repairs can modify them
  // in place and Blob snapshots just the selected region of each view.
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const framesPerTile = sampleRate;
  for (let index = Math.floor(start / framesPerTile); index * framesPerTile < end; index++) {
    const first = Math.max(0, start - index * framesPerTile);
    const last = Math.min(framesPerTile, end - index * framesPerTile);
    const tile = byIndex.get(index);
    const samples = tile?.samples;
    if (samples instanceof Uint8Array) {
      const pcm = tile?.opus ? await decodeRecordingOpus({ ...tile.opus, bytes: samples }, framesPerTile) : samples;
      chunks.push(pcm.subarray(first * bytesPerFrame, last * bytesPerFrame));
    } else if (samples) {
      const old = samples.subarray(first * channels, last * channels);
      chunks.push(bytesPerSample === pcm24Bytes ? packLegacyPcm(old) : new Uint8Array(old.buffer, old.byteOffset, old.byteLength));
    } else {
      chunks.push(new Uint8Array((last - first) * bytesPerFrame));
    }
  }
  if (layout.version !== 4) repairRecordingClicks(chunks, sampleRate, bytesPerSample);
  return {
    version: layout.version,
    blob: new Blob([pcmWavHeader(end - start, sampleRate, bytesPerSample, channels), ...chunks], { type: "audio/wav" }),
    startMs: start * 1000 / sampleRate,
    endMs: end * 1000 / sampleRate,
    full,
  };
}

export function readStoredRecording(uri: string, duration = Infinity) {
  return readRecording(uri, 0, duration > 0 ? duration : Infinity, false, true);
}
