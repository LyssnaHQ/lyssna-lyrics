import { ignoreFailure } from "../ignore-failure";
import { onAbort } from "../listen";
import { mixRecordedMono, replayMono, resampleReplay } from "./recording-pcm";
import { packLegacyPcm, pcm24Bytes } from "./pcm24";
import { checkV4Gaps, sealRecording, type RecordingEdges } from "./recording-seal";
import { channels, joinTileWrites, splitTileWrites, writeRecordingTile } from "./recording-tiles";
import {
  deleteRecordingEntries, latestLocation, openRecording, opusUri, recordingLocation, recordingWrite,
  readRecordedTilesByKey, readTileSets, readTileTimings, recordedTileBoundsByKey, tileRange, tileReader, trackCoverage, trackRecords,
  upgradeUri, v3Uri, type RecordingTile as Tile,
} from "./recording-store";
import { requestResult } from "../indexed-db";
import type { DiagnosticFields } from "../diagnostics";
import { forgetRecording, indexRecording, recordingCode, recordingKey, resolveRecording } from "./recording-identity";
import { decodeRecordingOpus, opusSampleRate } from "./recording-opus";
import { matchRecordingSamples, recordingSearchMs, type RecordingMatch } from "./recording-alignment";
import { inspectGap } from "./recording-repair";
import type { GapCheck, RepairEvidence } from "./recording-probes";
import { repairRecordingClicks } from "./recording-declick";
import { pcmWavHeader } from "./pcm-wav";
import {
  combineTiles, couldBeComplete, coverage, indexTiles, mergeRanges,
  nearestRecordingRange, partialSpans, recordingTimeline, unrecordedRanges, v4HeadMs, v4TailMs, type Range,
} from "./recording-timeline";
import {
  hasVerifiedSeal, legacySampleRate, publicUri, recordingInventory, recordingUri, recordingVersions,
  type RecordedSongInfo, type RecordingCoverage, type RecordingVersion, type TrackRecording,
} from "./recording-inventory";
export { couldBeComplete } from "./recording-timeline";
export type { RecordedSongInfo, RecordingCoverage, RecordingVersion } from "./recording-inventory";

export type RecordingPass = {
  track?: RecordedSongInfo;
  report?: (event: string, fields: DiagnosticFields) => void;
  queuedAt?: number;
  check?: GapCheck | null;
  placement?: { offsetMs: number; correlation?: number };
};

export type ReplayPacket = {
  uri: string;
  duration: number;
  startFrame: number;
  sampleRate: number;
  samples: Int32Array;
  suspect?: boolean;
  pass: RecordingPass;
};
export type SavedRecording = { version: RecordingVersion; blob: Blob; startMs: number; endMs: number; full: boolean };

export type RecordingUpdate = RecordingCoverage & {
  seconds: number[]; duration?: number; missingFrames?: number; edges?: RecordingEdges;
};

// Serialize writes for the same song across Spotify windows.
function withRecordingWrite<T>(uri: string, write: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(`lyssna-recording:${uri}`, write) : write();
}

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

const tileBytes = (tile: Tile) => tile.samples.byteLength +
  (tile.opus ? tile.opus.packetSizes.byteLength + tile.opus.description.byteLength : 0);

async function matchReplayPass(uri: string, packets: ReplayPacket[]) {
  const firstPacket = packets[0];
  const lastPacket = packets[packets.length - 1];
  const first = Math.max(0, Math.floor(firstPacket.startFrame / firstPacket.sampleRate - recordingSearchMs / 1000));
  const last = Math.floor((lastPacket.startFrame + lastPacket.samples.length / channels) / lastPacket.sampleRate + recordingSearchMs / 1000);
  if (last < first) return;
  const { sampleRate, tiles } = await readRecordedTilesByKey(await resolveRecording(uri), first, last);
  if (!tiles.length) return;

  const reference = new Float32Array((last - first + 1) * sampleRate);
  const ranges: Range[] = [];
  for (const { index, samples, opus, ranges: saved } of tiles) {
    const offset = (index - first) * sampleRate;
    const pcm = opus && samples instanceof Uint8Array
      ? await decodeRecordingOpus({ ...opus, bytes: samples }, sampleRate) : samples;
    for (const { start, end } of saved) {
      ranges.push({ start: offset + start, end: offset + end });
      mixRecordedMono(pcm, start, end, reference, offset);
    }
  }
  const covered = mergeRanges(ranges);
  const probeIndexes = new Set([0, Math.floor((packets.length - 1) / 2), packets.length - 1]);
  const matches: RecordingMatch[] = [];
  for (const index of probeIndexes) {
    const packet = resampleReplay(packets[index], sampleRate);
    const frames = Math.min(packet.samples.length / channels, Math.round(sampleRate * 0.085));
    const match = matchRecordingSamples(replayMono(packet.samples, frames), reference,
      packet.startFrame - first * sampleRate, covered, sampleRate);
    if (match) matches.push(match);
  }
  const best = matches.sort((left, right) => right.correlation - left.correlation)[0];
  if (best && matches.every(({ offset }) => Math.abs(offset - best.offset) <= sampleRate * 0.0005)) {
    return { offsetMs: best.offset * 1000 / sampleRate, correlation: best.correlation };
  }
}

type ReportAlignment = (match: { offsetMs: number; correlation: number }) => void;

async function alignReplayPass(uri: string, packets: ReplayPacket[], onAligned: ReportAlignment) {
  const pass = packets[0].pass;
  if (pass.placement) return;
  const match = await matchReplayPass(uri, packets).catch(ignoreFailure);
  pass.placement = match ?? { offsetMs: 0 };
  if (match) onAligned(match);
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

async function savePackets(uri: string, packets: ReplayPacket[], evidence: RepairEvidence[]) {
  const write = recordingWrite(await openRecording());
  const { transaction, done, tracks, tiles } = write;
  const duration = packets[0].duration;
  let summary: RecordingUpdate | undefined;
  try {
    const previous = await requestResult<TrackRecording | undefined>(tracks.get(uri));
    if (previous?.version === 4 && !previous.checkedGaps) await checkV4Gaps(tiles, tracks, previous);
    const sampleRate = previous?.sampleRate ?? packets[0].sampleRate;
    if (previous && hasVerifiedSeal(previous)) {
      summary = { uri, sampleRate, frames: previous.frames, sealed: true, seconds: [] };
    } else {
      const aligned = packets.map((packet) => {
        const resampled = resampleReplay(packet, sampleRate);
        const offset = Math.round((packet.pass.placement?.offsetMs ?? 0) * sampleRate / 1000);
        return { ...resampled, startFrame: resampled.startFrame + offset };
      });
      const seconds: number[] = [];
      const pass = packets[0].pass;
      // A new take must not try to repair holes from its own first batch.
      if (!previous) pass.check = null;
      let spans = previous ? partialSpans(previous, duration) : [];
      const layout = async (verify = false) => {
        if (verify && spans === previous?.spans) spans = undefined;
        return spans ??= recordingTimeline(await readTileTimings(tiles, uri),
          sampleRate, Math.ceil(duration * sampleRate / 1000), duration, true).timeline;
      };
      const removed = pass.check !== null
        ? await inspectGap(tiles, uri, sampleRate, duration, pass, aligned, seconds, evidence, layout) : 0;
      // Reopening or shifting samples invalidates the old boundaries.
      if (seconds.length) spans = undefined;
      const changes = splitTileWrites(aligned, sampleRate);
      const next: TrackRecording = {
        uri, sampleRate, frames: (previous?.frames ?? 0) - removed, bytes: previous ? previous.bytes : 0, savedAt: Date.now(),
        isrc: previous?.isrc ?? recordingCode(publicUri(uri)),
        track: previous?.track ?? pass.track ?? (!previous
          ? (await requestResult<TrackRecording | undefined>(tracks.get(publicUri(uri))))?.track : undefined),
        duration: duration || previous?.duration,
        version: 4, checkedGaps: true,
      };
      let writtenThrough = 0;
      await Promise.all([...changes].map(async ([index, writes]) => {
        const existing = await requestResult<Tile | undefined>(tiles.get([uri, index]));
        const tile: Tile = existing ?? { uri, index, samples: new Uint8Array(sampleRate * channels * pcm24Bytes), ranges: [] };
        const previousBytes = existing ? tileBytes(tile) : 0;
        const packed = tile.samples instanceof Int16Array ? packLegacyPcm(tile.samples) : tile.samples;
        const before = coverage(tile.ranges);
        let changed = false;
        for (const write of before ? joinTileWrites(writes) : writes) {
          if (!writeRecordingTile(packed, tile, write, sampleRate)) continue;
          changed = true;
        }
        if (!changed) return;
        tile.samples = packed;
        const frames = coverage(tile.ranges);
        const base = index * sampleRate;
        writtenThrough = Math.max(writtenThrough, base + tile.ranges.at(-1)!.end);
        if (spans) for (const { start, end } of tile.ranges) spans.push({ start: base + start, end: base + end });
        next.frames += frames - before;
        if (next.bytes !== undefined) next.bytes += tileBytes(tile) - previousBytes;
        tiles.put(tile);
        seconds.push(index);
      }));
      if (seconds.length) {
        // A successful seal already writes the final record in this transaction.
        const partial = spans && partialSpans(next, duration, mergeRanges(spans));
        const edges = partial ? undefined : await sealRecording(write, next, duration);
        if (partial) {
          next.spans = partial;
          writtenThrough = partial.at(-1)!.end;
        }
        if (!edges) tracks.put(next);
        // A contiguous take covers every frame up to its last write. Only
        // re-read the timeline when a hole opens behind the recording head.
        const missingFrames = Math.max(0, writtenThrough - next.frames);
        summary = { uri, sampleRate, frames: next.frames, sealed: !!edges, edges, seconds, duration, missingFrames };
      } else if (previous && spans && !previous.spans && partialSpans(previous, duration, spans)) {
        // Index an older take on its first repair scan even if the join failed.
        tracks.put({ ...previous, spans });
      }
    }
  } catch (error) {
    try { transaction.abort(); } catch { /* The request may already have aborted the transaction. */ }
    await done.catch(ignoreFailure);
    throw error;
  }
  await done;
  // Keep metadata on the recording itself. A later cache clear should also
  // stick while this pass continues writing audio.
  if (summary) for (const packet of packets) packet.pass.track = undefined;
  return summary && { ...summary, uri: publicUri(uri), version: 4 as const };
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

async function deleteRecording(uri: string) {
  await withRecordingWrite(uri, async () => {
    const write = recordingWrite(await openRecording());
    deleteRecordingEntries(write, uri);
    deleteRecordingEntries(write, v3Uri(uri));
    deleteRecordingEntries(write, upgradeUri(uri));
    await write.done;
  });
  for (const detail of forgetRecording(uri)) window.dispatchEvent(new CustomEvent(savedAudioCleared, { detail }));
}

export const savedAudioCleared = "lyssna-lyrics:saved-audio-cleared";
export const savedAudioUpdated = "lyssna-lyrics:saved-audio-updated";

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

export function createCapturedReplay(onSaved: (summary: RecordingUpdate) => void, onError: () => void, onAligned: ReportAlignment) {
  const pending: ReplayPacket[] = [];
  const evidence: RepairEvidence[] = [];
  const removing = new Map<string, Promise<void>>();
  let resolving: string | undefined;
  let saving: Promise<void> | undefined;

  function flush() {
    if (saving) return saving;
    if (!pending.length) return Promise.resolve();
    saving = (async () => {
      while (pending.length) {
        // A pass has its own clock and gap probes, even within one song.
        let count = 1;
        while (count < 10 && pending[count]?.pass === pending[0].pass) count++;
        const packets = pending.splice(0, count);
        const requested = packets[0].uri;
        try {
          resolving = requested;
          const uri = await resolveRecording(requested, packets[0].duration, "save");
          // Deletion can finish while an ISRC lookup is still in flight.
          if (!resolving) continue;
          resolving = undefined;
          const saved = await withRecordingWrite(uri, async () => {
            if (removing.has(uri)) return;
            const { key, legacy } = await latestLocation(uri);
            await alignReplayPass(key, packets, onAligned);
            if (removing.has(uri)) return;
            if (evidence.length && evidence[0].key !== key) evidence.length = 0;
            const saved = await savePackets(key, packets, evidence);
            if (saved?.sealed) evidence.length = 0;
            if (saved && !saved.sealed) saved.legacy = legacy;
            return saved;
          });
          if (!saved || removing.has(uri)) continue;
          indexRecording({ key: uri, isrc: recordingCode(uri), coverage: saved, duration: saved.duration ?? packets[0].duration });
          onSaved({ ...saved, uri: requested });
          if (saved.seconds.length) window.dispatchEvent(new CustomEvent(savedAudioUpdated, { detail: saved }));
        } catch { onError(); }
      }
    })().catch(onError).finally(() => { saving = undefined; });
    return saving;
  }

  return {
    append(packet: ReplayPacket) {
      if (removing.has(recordingKey(packet.uri))) return;
      packet.pass.queuedAt ??= performance.now();
      pending.push(packet);
      if (pending.length >= 10) void flush();
    },
    flush,
    resetRepairs() { evidence.length = 0; },
    flushLive() {
      const first = pending[0];
      // Let a newly resumed pass collect a few batches for matching before committing its position.
      if (first && !first.pass.placement && pending[2]?.pass !== first.pass &&
        performance.now() - (first.pass.queuedAt ?? 0) < 300) return;
      void flush();
    },
    async read(uri: string, positionMs: number, duration: number, completeOnly = false) {
      await flush();
      return readRecording(uri, positionMs, duration, completeOnly);
    },
    missing: missingRecordingRanges,
    remove(uri: string, physical = false) {
      evidence.length = 0;
      if (!physical) uri = recordingKey(uri);
      if (resolving && recordingKey(resolving) === uri) resolving = undefined;
      const existing = removing.get(uri);
      if (existing) return existing;
      // A deletion wins over queued packets for this track. Other songs can keep saving.
      for (let index = pending.length - 1; index >= 0; index--) {
        if (recordingKey(pending[index].uri) === uri) pending.splice(index, 1);
      }
      const deletion = deleteRecording(uri).finally(() => { removing.delete(uri); });
      removing.set(uri, deletion);
      return deletion;
    },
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
