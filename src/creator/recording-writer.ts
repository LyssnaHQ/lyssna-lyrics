import { ignoreFailure } from "../ignore-failure";
import { resampleReplay } from "./recording-pcm";
import { packLegacyPcm, pcm24Bytes } from "./pcm24";
import { checkV4Gaps, sealRecording, type RecordingEdges } from "./recording-seal";
import { channels, joinTileWrites, splitTileWrites, writeRecordingTile } from "./recording-tiles";
import {
  deleteRecordingEntries, openRecording, recordingLocation, recordingWrite, recordingWriteKey,
  readTileTimings, tileBytes,
  upgradeUri, v3Uri, type RecordingTile as Tile,
} from "./recording-store";
import { requestResult } from "../indexed-db";
import type { DiagnosticFields } from "../diagnostics";
import { forgetRecording, indexRecording, recordingCode, recordingKey, resolveRecording } from "./recording-identity";
import { matchReplayPass } from "./recording-overlap";
import type { GapRecovery } from "./recording-alignment";
import { inspectGap } from "./recording-repair";
import type { GapCheck, RepairEvidence } from "./recording-probes";
import { coverage, mergeRanges, partialSpans, recordingTimeline } from "./recording-timeline";
import {
  hasVerifiedSeal, publicUri, type RecordedSongInfo, type RecordingCoverage, type TrackRecording,
} from "./recording-inventory";

export type RecordingPass = {
  track?: RecordedSongInfo;
  report?: (event: string, fields: DiagnosticFields) => void;
  queuedAt?: number;
  lastWriteReport?: number;
  freshKey?: string;
  inputEnd?: number;
  missingFrames?: number;
  check?: GapCheck | null;
  placement?: { offsetMs: number; correlation?: number };
  recovery?: GapRecovery;
};

export type ReplayPacket = {
  uri: string;
  duration: number;
  startFrame: number;
  sampleRate: number;
  samples: Int32Array;
  suspect?: boolean;
  confirmed?: boolean;
  enqueuedAt?: number;
  pass: RecordingPass;
};

export type RecordingUpdate = RecordingCoverage & {
  seconds: number[]; duration?: number; missingFrames?: number; edges?: RecordingEdges;
};

// Serialize writes for the same song across Spotify windows.
function withRecordingWrite<T>(uri: string, write: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(`lyssna-recording:${uri}`, write) : write();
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
      if (pass.check === undefined) pass.report?.("recording-pass-start", {
        sampleRate, fresh, savedFrames: previous?.frames ?? 0, firstFrame: aligned[0].startFrame,
        savedRanges: spans?.length, firstGapStart: spans && spans.length > 1 ? spans[0].end : undefined,
        firstGapEnd: spans?.[1]?.start, secondGapStart: spans && spans.length > 2 ? spans[1].end : undefined,
        secondGapEnd: spans?.[2]?.start,
      });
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
        if (partial) next.spans = partial;
        if (!edges) tracks.put(next);
        // A repair may only touch an early tile. If a shift or replacement
        // invalidated the index, find the actual last recorded frame in
        // this transaction. An empty tile can remain after a left shift.
        let through = partial?.at(-1)?.end;
        if (!edges && through === undefined) {
          await readTileTimings(tiles, uri, tile => {
            const last = tile.ranges.at(-1);
            if (!last) return;
            through = tile.index * sampleRate + last.end;
            return false;
          }, "prev");
        }
        const missingFrames = Math.max(0, (through ?? next.frames) - next.frames);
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
  if (summary && (summary.sealed || summary.missingFrames !== pass.missingFrames)) {
    pass.missingFrames = summary.missingFrames;
    pass.report?.("recording-pass-coverage", {
      fresh: pass.freshKey === requested, sampleRate: summary.sampleRate, savedFrames: summary.frames,
      missingFrames: summary.missingFrames, sealed: !!summary.sealed,
      totalMissingFrames: Math.max(0, Math.ceil(duration * summary.sampleRate / 1000) - summary.frames),
    });
  }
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
    const first = packets[0], pass = first.pass;
    const count = packets.length;
    const started = pass.report ? performance.now() : undefined;
    for (let attempt = 0; active && !removing.has(uri); attempt++) {
      try {
        return await withRecordingWrite(uri, async () => {
          if (!active || removing.has(uri)) return;
          const key = recordingWriteKey(uri);
          const locked = started === undefined ? 0 : performance.now();
          await alignReplayPass(key, packets, onAligned);
          if (!active || removing.has(uri)) return;
          if (evidence.length && evidence[0].key !== key) evidence.length = 0;
          const aligned = started === undefined ? 0 : performance.now();
          const missingBefore = pass.missingFrames;
          const saved = await savePackets(uri, packets, evidence);
          if (started !== undefined && pass.report) {
            const done = performance.now();
            if (!pass.lastWriteReport || done - pass.lastWriteReport >= 5000 || done - started >= 100 ||
                saved?.edges || pass.missingFrames !== missingBefore) {
              pass.lastWriteReport = done;
              pass.report("recording-write-timing", {
                packets: count, outputPackets: packets.length, backlog: pending.length, attempt,
                queueMs: first.enqueuedAt !== undefined ? started - first.enqueuedAt : undefined,
                lockAndRetryMs: locked - started, alignmentMs: aligned - locked, storageAndRepairMs: done - aligned,
                totalMs: done - started, changedTiles: saved?.seconds.length ?? 0, sealed: saved?.sealed,
                savedFrames: saved?.frames, missingFrames: saved?.missingFrames, evidenceCount: evidence.length,
                offsetMs: pass.placement?.offsetMs, correlation: pass.placement?.correlation,
              });
            }
          }
          if (saved?.sealed) evidence.length = 0;
          return saved;
        });
      } catch (error) {
        if (!active) return;
        pass.report?.("recording-write-interrupted", {
          attempt, packets: packets.length, backlog: pending.length, retryable: interruptedWrite(error),
          quota: error instanceof DOMException && error.name === "QuotaExceededError",
        });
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
      // Observe the queue before resampling, alignment or any storage edits.
      const { pass, startFrame, sampleRate, samples } = packet;
      if (pass.inputEnd !== undefined && startFrame !== pass.inputEnd) pass.report?.("recording-input-discontinuity", {
        sampleRate, expectedFrame: pass.inputEnd, startFrame, differenceFrames: startFrame - pass.inputEnd,
      });
      pass.inputEnd = startFrame + samples.length / channels;
      if (pass.report) packet.enqueuedAt = performance.now();
      pass.queuedAt ??= packet.enqueuedAt ?? performance.now();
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
