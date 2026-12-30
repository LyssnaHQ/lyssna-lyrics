import { requestResult } from "../indexed-db";
import { stereoPeaks } from "./pcm24";
import { dropoutLimits } from "./recording-alignment";
import {
  hasVerifiedSeal, legacySampleRate, publicUri, recordingSealVersion, type TrackRecording,
} from "./recording-inventory";
import {
  deleteRecordingEntries, readTileTimings, v3Uri, type recordingWrite, type RecordingTile as Tile,
} from "./recording-store";
import {
  couldBeComplete, coverage, recordingEdgeToleranceMs, recordingTimeline, unrecordedRanges,
  v4HeadMs, v4TailMs, type Range,
} from "./recording-timeline";

export type RecordingEdges = { leadingZeroFrames: number; trailingZeroFrames: number; inspectedFrames: number };

// Measure the saved edges once during the existing completion scan. This
// includes any overlap corrections and never adds audio samples to the log.
function measureEdges(tile: Tile, rate: number, total: number, edges: RecordingEdges) {
  const pcm = tile.samples;
  if (!(pcm instanceof Uint8Array)) return;
  const base = tile.index * rate;
  for (const range of tile.ranges) {
    const first = base + range.start;
    const last = Math.min(total, base + range.end);
    const audible = stereoPeaks(pcm, first - base, last - base);
    for (let i = first; i < Math.min(last, edges.leadingZeroFrames); i++) {
      if (audible(i - base)) { edges.leadingZeroFrames = i; break; }
    }
    for (let i = last - 1; i >= Math.max(first, total - edges.trailingZeroFrames); i--) {
      if (audible(i - base)) { edges.trailingZeroFrames = total - i - 1; break; }
    }
  }
}

export async function sealRecording(write: ReturnType<typeof recordingWrite>, record: TrackRecording, duration: number) {
  const { tracks, tiles } = write;
  const rate = record.sampleRate!;
  if (!couldBeComplete(record.frames, duration, rate)) return;
  const total = Math.ceil(duration * rate / 1000);
  const inspectedFrames = Math.min(total, Math.round(rate * recordingEdgeToleranceMs / 1000));
  const edges = { leadingZeroFrames: inspectedFrames, trailingZeroFrames: inspectedFrames, inspectedFrames };
  // An unfinished tail is common. Scan backwards, rejecting any second
  // with too few recorded frames to reach the next one. Counts alone
  // cannot prove a continuous take, so still verify the full timeline.
  const head = Math.round(rate * v4HeadMs / 1000);
  let requiredEnd = total - Math.round(rate * v4TailMs / 1000);
  const timings = await readTileTimings(tiles, record.uri, tile => {
    const base = tile.index * rate;
    if (base < requiredEnd) {
      if (coverage(tile.ranges) < requiredEnd - Math.max(base, head)) return false;
      requiredEnd = base;
    }
    if (base < inspectedFrames || base + rate > total - inspectedFrames) {
      measureEdges(tile, rate, total, edges);
    }
  }, "prev");
  if (!recordingTimeline(timings.reverse(), rate, total, duration, true).full) return;
  tracks.put({ ...record, sealed: true, sealVersion: recordingSealVersion });
  const uri = publicUri(record.uri);
  deleteRecordingEntries(write, uri);
  deleteRecordingEntries(write, v3Uri(uri));
  return edges;
}

// Earlier V4 builds accepted some short blocks of digital silence. Inspect
// each recording once, carrying a run across one-second storage boundaries.
// Only change coverage. Keep the original PCM until a repair succeeds.
export async function checkV4Gaps(tiles: IDBObjectStore, tracks: IDBObjectStore, record: TrackRecording) {
  const rate = record.sampleRate ?? legacySampleRate;
  const { minimum, limit, shoulder, edge } = dropoutLimits(rate);
  const gaps: Range[] = [];
  let expected = -1, zeroStart = -1, lastSignal = -Infinity;
  const timings = await readTileTimings(tiles, record.uri, ({ index, samples, ranges }) => {
    if (!(samples instanceof Uint8Array)) return;
    const base = index * rate;
    for (const { start, end } of ranges) {
      if (base + start !== expected) {
        zeroStart = -1;
        lastSignal = -Infinity;
      }
      expected = base + end;
      const peakAt = stereoPeaks(samples, start, end);
      let scanUntil = start;
      for (let i = start; i < end; i++) {
        // A full dropout must hit a probe. Keep the previous shoulder
        // so a run starting just after the last nonzero probe can qualify.
        if (i >= scanUntil && zeroStart < 0) {
          scanUntil = i + minimum;
          while (scanUntil - 1 < end && peakAt(scanUntil - 1)) scanUntil += minimum;
          i = Math.max(i, scanUntil - minimum - 1 - shoulder);
        }
        const peak = peakAt(i);
        const frame = base + i;
        if (!peak) {
          if (zeroStart < 0) zeroStart = frame;
          while (i + 1 < end && !peakAt(i + 1)) i++;
          continue;
        }
        if (zeroStart >= 0 && zeroStart - lastSignal <= shoulder && frame - zeroStart >= minimum &&
            frame - zeroStart <= limit && peak >= edge) gaps.push({ start: zeroStart, end: frame });
        zeroStart = -1;
        if (peak >= edge) lastSignal = frame;
      }
    }
  });
  const affected = new Map<number, Range[]>();
  for (const { start, end } of gaps) {
    for (let index = Math.floor(start / rate); index * rate < end; index++) {
      const ranges = affected.get(index) ?? [];
      ranges.push({ start: Math.max(0, start - index * rate), end: Math.min(rate, end - index * rate) });
      affected.set(index, ranges);
    }
  }
  for (const [index, holes] of affected) {
    const tile = await requestResult<Tile>(tiles.get([record.uri, index]));
    tile.ranges = tile.ranges.flatMap(({ start, end }) => unrecordedRanges(holes, start, end));
    tiles.put(tile);
  }
  const duration = record.duration ?? record.track?.duration;
  record.frames -= coverage(gaps);
  record.sealed = hasVerifiedSeal(record) && !gaps.length && !!duration &&
    recordingTimeline(timings, rate, Math.ceil(rate * duration / 1000), duration, true).full;
  delete record.spans;
  record.checkedGaps = true;
  tracks.put(record);
  return [...affected.keys()];
}
