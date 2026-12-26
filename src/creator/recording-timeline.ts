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

export function mergeRanges(ranges: Range[], tolerance = 0) {
  const merged: Range[] = [];
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end + tolerance) previous.end = Math.max(previous.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

// Prefer the longer clip on a tie. Equal lengths keep timeline order.
export function nearestRecordingRange(ranges: Range[], position: number, minimum: number) {
  let best: Range | undefined;
  let distance = Infinity;
  let length = 0;
  for (const range of ranges) {
    const frames = range.end - range.start;
    if (!(frames >= minimum)) continue;
    const gap = Math.max(range.start - position, position - range.end, 0) || 0;
    if (!best || gap < distance || (gap === distance && frames > length)) {
      best = range;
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
  const edgeTolerance = Math.round(sampleRate * recordingEdgeToleranceMs / 1000);
  const gapTolerance = Math.round(sampleRate * recordingGapToleranceMs / 1000);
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
  const ranges = v4 ? timeline : mergeRanges(timeline, gapTolerance);
  const head = v4 ? Math.round(sampleRate * v4HeadMs / 1000) : edgeTolerance;
  const tail = v4 ? Math.round(sampleRate * v4TailMs / 1000) : edgeTolerance;
  const full = timeline.length === 1 && timeline[0].start <= head && timeline[0].end >= total - tail &&
    couldBeComplete(coverage(timeline), duration, sampleRate);
  return { timeline, ranges, full };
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
