import type { TrackRecording } from "./recording-inventory";
import { opusSampleRate } from "./recording-opus";

export const recordingEdgeToleranceMs = 250;
export const v4HeadMs = 2;
// Spotify rounds duration to milliseconds. Never seal a missing audio block.
export const v4TailMs = 1;
const recordingGapToleranceMs = 60;

export type Range = { start: number; end: number };
export type TileTiming = { index: number; ranges: Range[] };

export function couldBeComplete(frames: number, duration: number, sampleRate: number) {
  const total = Math.round(duration * sampleRate / 1000);
  return total > 0 && frames >= Math.max(total * 0.95, total - Math.round(sampleRate * 0.56));
}

export const coverage = (ranges: Range[]) => ranges.reduce((sum, { start, end }) => sum + end - start, 0);

export function mergeRanges(ranges: Range[]) {
  const merged: Range[] = [];
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

// Only legacy playback can bridge small gaps. Completeness checks use the
// exact timeline, and exports that include gaps only need its outer edges.
export function nearestRecordingRange(timeline: Range[], position: number, sampleRate: number, v4: boolean) {
  const tolerance = v4 ? 0 : Math.round(sampleRate * recordingGapToleranceMs / 1000);
  const minimum = sampleRate / 2;
  // Prefer the longer clip on a tie. Equal lengths keep timeline order.
  let best: Range | undefined;
  let distance = Infinity;
  let length = 0;
  for (let i = 0; i < timeline.length; i++) {
    const first = timeline[i];
    const { start } = first;
    let { end } = first;
    while (i + 1 < timeline.length && timeline[i + 1].start <= end + tolerance) end = timeline[++i].end;
    const frames = end - start;
    if (!(frames >= minimum)) continue;
    const gap = Math.max(start - position, position - end, 0) || 0;
    if (gap > distance) break; // Later ranges can only be farther away.
    if (!best || gap < distance || frames > length) {
      best = end === first.end ? first : { start, end };
      distance = gap;
      length = frames;
    }
  }
  return best;
}

export function unrecordedRanges(ranges: Range[], start: number, end: number) {
  const missing: Range[] = [];
  let next = start;
  for (const range of ranges) {
    if (range.start >= end) break;
    if (range.start > next) missing.push({ start: next, end: range.start });
    next = Math.max(next, range.end);
    if (next >= end) break;
  }
  if (next < end) missing.push({ start: next, end });
  return missing;
}

export function recordingTimeline(tiles: TileTiming[], sampleRate: number, total: number, duration: number, v4: boolean) {
  // Cursors normally yield consecutive tiles. Compact those while reading.
  // Mixed legacy and Opus tiles can arrive out of order, so merge again if needed.
  const spans: Range[] = [];
  let ordered = true;
  for (const tile of tiles) {
    const base = tile.index * sampleRate;
    for (const range of tile.ranges) {
      const start = base + range.start;
      const end = Math.min(total, base + range.end);
      if (!(end > start)) continue;
      const previous = spans[spans.length - 1];
      if (previous && start < previous.start) ordered = false;
      if (previous && start >= previous.start && start <= previous.end) previous.end = Math.max(previous.end, end);
      else spans.push({ start, end });
    }
  }
  const timeline = ordered ? spans : mergeRanges(spans);
  return { timeline, full: timelineFull(timeline, sampleRate, total, duration, v4) };
}

function timelineFull(timeline: Range[], sampleRate: number, total: number, duration: number, v4: boolean) {
  const edgeTolerance = Math.round(sampleRate * recordingEdgeToleranceMs / 1000);
  const head = v4 ? Math.round(sampleRate * v4HeadMs / 1000) : edgeTolerance;
  const tail = v4 ? Math.round(sampleRate * v4TailMs / 1000) : edgeTolerance;
  return timeline.length === 1 && timeline[0].start <= head && timeline[0].end >= total - tail &&
    couldBeComplete(timeline[0].end - timeline[0].start, duration, sampleRate);
}

// Only unsealed V4 takes carry a bounded timing index. It can rule out a
// complete take, but never certify one. Fall back to the tiles on any mismatch.
export function partialSpans(record: TrackRecording, duration: number, spans = record.spans) {
  if (record.version !== 4 || !record.uri.startsWith("v4:") || !record.checkedGaps || record.sealed ||
      !record.sampleRate || !duration || record.duration !== duration ||
      !Array.isArray(spans) || !spans.length || spans.length > 128) return;
  const total = Math.ceil(duration * record.sampleRate / 1000);
  let last = -1;
  for (const span of spans) {
    if (!span || !Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end) ||
        span.start <= last || span.end <= span.start || span.end > total) return;
    last = span.end;
  }
  if (coverage(spans) === record.frames && !timelineFull(spans, record.sampleRate, total, duration, true)) return spans;
}

// A store is unique by [uri, index]. For legacy 48 kHz recordings the
// compressed tile takes priority over the raw tile at the same index.
export function indexTiles<T extends TileTiming>(raw: T[], compact: T[], sampleRate: number) {
  const tiles = new Map<number, T>();
  for (const tile of raw) tiles.set(tile.index, tile);
  if (sampleRate === opusSampleRate) for (const tile of compact) tiles.set(tile.index, tile);
  return tiles;
}

export function combineTiles<T extends TileTiming>(raw: T[], compact: T[], sampleRate: number) {
  if (!compact.length || sampleRate !== opusSampleRate) return raw;
  if (!raw.length) return compact;
  return [...indexTiles(raw, compact, sampleRate).values()];
}
