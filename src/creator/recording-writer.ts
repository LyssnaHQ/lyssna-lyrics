import { ignoreFailure } from "../ignore-failure";
import { mixRecordedMono, replayMono, resampleReplay } from "./recording-pcm";
import { packLegacyPcm, pcm24Bytes } from "./pcm24";
import { checkV4Gaps, sealRecording, type RecordingEdges } from "./recording-seal";
import { channels, joinTileWrites, splitTileWrites, writeRecordingTile } from "./recording-tiles";
import {
  deleteRecordingEntries, openRecording, recordingLocation, recordingWrite, recordingWriteKey,
  readRecordedTilesByKey, readTileTimings, tileBytes,
  upgradeUri, v3Uri, type RecordingTile as Tile,
} from "./recording-store";
import { requestResult } from "../indexed-db";
import type { DiagnosticFields } from "../diagnostics";
import { forgetRecording, indexRecording, recordingCode, recordingKey, resolveRecording } from "./recording-identity";
import { decodeRecordingOpus } from "./recording-opus";
import { matchRecordingSamples, recordingSearchMs, type RecordingMatch } from "./recording-alignment";
import { inspectGap } from "./recording-repair";
import type { GapCheck, RepairEvidence } from "./recording-probes";
import { coverage, mergeRanges, partialSpans, recordingTimeline, type Range } from "./recording-timeline";
import {
  hasVerifiedSeal, publicUri, type RecordedSongInfo, type RecordingCoverage, type TrackRecording,
} from "./recording-inventory";

export type RecordingPass = {
  track?: RecordedSongInfo;
  report?: (event: string, fields: DiagnosticFields) => void;
  queuedAt?: number;
  freshKey?: string;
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

export type RecordingUpdate = RecordingCoverage & {
  seconds: number[]; duration?: number; missingFrames?: number; edges?: RecordingEdges;
};

// Serialize writes for the same song across Spotify windows.
function withRecordingWrite<T>(uri: string, write: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(`lyssna-recording:${uri}`, write) : write();
}

async function matchReplayPass(uri: string, packets: ReplayPacket[]) {
  const firstPacket = packets[0];
  const lastPacket = packets[packets.length - 1];
  const first = Math.max(0, Math.floor(firstPacket.startFrame / firstPacket.sampleRate - recordingSearchMs / 1000));
  const last = Math.floor((lastPacket.startFrame + lastPacket.samples.length / channels) / lastPacket.sampleRate + recordingSearchMs / 1000);
  if (last < first) return;
  const { sampleRate, tiles } = await readRecordedTilesByKey(uri, first, last);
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
  // A failed read says nothing about alignment. Retry the batch before
  // choosing the playback clock as a fallback for a genuine miss.
  const match = await matchReplayPass(uri, packets);
  pass.placement = match ?? { offsetMs: 0 };
  if (match) onAligned(match);
}

async function savePackets(requested: string, packets: ReplayPacket[], evidence: RepairEvidence[]) {
  const write = recordingWrite(await openRecording());
  const { transaction, done, tracks, tiles } = write;
  const { duration, pass } = packets[0];
  let fresh = false;
  let repair: Awaited<ReturnType<typeof inspectGap>>;
  let summary: RecordingUpdate | undefined;
  try {
    // Read older coverage in the write transaction too. A separate lookup
    // adds a round trip for every batch and can become stale before the write.
    const { key: uri, raw: previous, legacy } = await recordingLocation(tracks, requested, true, "raw");
    fresh = !previous;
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
      let spans = previous ? partialSpans(previous, duration) : [];
      const layout = async (verify = false) => {
        if (verify && spans === previous?.spans) spans = undefined;
        return spans ??= recordingTimeline(await readTileTimings(tiles, uri),
          sampleRate, Math.ceil(duration * sampleRate / 1000), duration, true).timeline;
      };
      if (previous && pass.check !== null)
        repair = await inspectGap(tiles, uri, sampleRate, duration, pass, aligned, seconds, evidence, layout);
      // Reopening or shifting samples invalidates the old boundaries.
      if (seconds.length) spans = undefined;
      const changes = splitTileWrites(aligned, sampleRate);
      const next: TrackRecording = {
        uri, sampleRate, frames: (previous?.frames ?? 0) - (repair?.removed ?? 0), bytes: previous ? previous.bytes : 0, savedAt: Date.now(),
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
        if (!edges) summary.legacy = legacy;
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
  if (fresh) pass.freshKey = requested;
  if (repair) repair.commit();
  else pass.check = null; // Never repair holes from this take's own first batch.
  // Keep metadata on the recording itself. A later cache clear should also
  // stick while this pass continues writing audio.
  if (summary) for (const packet of packets) packet.pass.track = undefined;
  return summary && { ...summary, uri: publicUri(summary.uri), version: 4 as const };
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

const packetBatch = 10;

// An aborted transaction can report null when all requests succeeded.
// Permission, quota and input errors require user or caller intervention.
function interruptedWrite(error: unknown) {
  return error === null || (error instanceof DOMException &&
    ["AbortError", "UnknownError", "InvalidStateError", "TransactionInactiveError"].includes(error.name));
}

export function createRecordingWriter(onSaved: (summary: RecordingUpdate) => void, onError: () => void, onAligned: ReportAlignment) {
  const pending: ReplayPacket[] = [];
  let evidence: RepairEvidence[] = [];
  const removing = new Map<string, Promise<void>>();
  let active: { requested: string; uri?: string } | undefined;
  let saving: Promise<void> | undefined;

  async function writeBatch(uri: string, packets: ReplayPacket[]) {
    for (let attempt = 0; active && !removing.has(uri); attempt++) {
      try {
        return await withRecordingWrite(uri, async () => {
          if (!active || removing.has(uri)) return;
          const key = recordingWriteKey(uri);
          await alignReplayPass(key, packets, onAligned);
          if (!active || removing.has(uri)) return;
          if (evidence.length && evidence[0].key !== key) evidence.length = 0;
          const saved = await savePackets(uri, packets, evidence);
          if (saved?.sealed) evidence.length = 0;
          return saved;
        });
      } catch (error) {
        if (!active) return;
        if (packets.length > packetBatch) {
          // A larger write can exceed the space left on disk. Retry at
          // normal size, preserving the original order of the rest.
          packets[0].pass.freshKey = undefined;
          pending.unshift(...packets.splice(packetBatch));
          if (error instanceof DOMException && error.name === "QuotaExceededError") continue;
        }
        if (attempt >= 2 || !interruptedWrite(error)) throw error;
        // Release the song lock between attempts. A delete must win
        // even if it finishes before the next transaction starts.
        await new Promise(resolve => setTimeout(resolve, attempt ? 80 : 20));
      }
    }
  }

  async function drain() {
    try {
      while (pending.length) {
        // A pass has its own clock and gap probes, even within one song.
        const first = pending[0];
        // Drain an existing backlog in larger chunks only for a fresh
        // take. Never wait for more audio or widen a repair window.
        const limit = pending.length > packetBatch && first.pass.freshKey === recordingKey(first.uri)
          ? 60 : packetBatch;
        let count = 1;
        while (count < limit && pending[count]?.pass === first.pass) count++;
        const packets = pending.splice(0, count);
        const requested = packets[0].uri;
        try {
          active = { requested };
          const uri = await resolveRecording(requested, packets[0].duration, "save");
          if (!active) continue;
          active.uri = uri;
          const saved = await writeBatch(uri, packets);
          if (!saved || !active || removing.has(uri)) continue;
          indexRecording({ key: uri, isrc: recordingCode(uri), coverage: saved, duration: saved.duration ?? packets[0].duration });
          onSaved({ ...saved, uri: requested });
          if (saved.seconds.length) window.dispatchEvent(new CustomEvent(savedAudioUpdated, { detail: saved }));
        } catch { onError(); }
        finally { active = undefined; }
      }
    } finally {
      // Finish in the same turn as the empty check. A later flush must
      // never join a promise whose loop has already stopped.
      saving = undefined;
    }
  }

  function flush() {
    return saving ?? (pending.length ? saving = drain() : Promise.resolve());
  }

  return {
    append(packet: ReplayPacket) {
      if (removing.has(recordingKey(packet.uri))) return;
      packet.pass.queuedAt ??= performance.now();
      pending.push(packet);
      if (pending.length >= packetBatch) void flush();
    },
    flush,
    resetRepairs() { evidence = []; },
    flushLive() {
      const first = pending[0];
      // Let a newly resumed pass collect a few batches for matching before committing its position.
      if (first && !first.pass.placement && pending[2]?.pass !== first.pass &&
        performance.now() - (first.pass.queuedAt ?? 0) < 300) return;
      void flush();
    },
    remove(uri: string, physical = false) {
      evidence = [];
      if (!physical) uri = recordingKey(uri);
      if (active && (active.uri === uri || recordingKey(active.requested) === uri)) active = undefined;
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
