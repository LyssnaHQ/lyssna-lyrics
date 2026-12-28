import { hasWordTiming, lineTimingOnly, timed } from "./line-timing";
import { setLineTiming } from "./timing-input";
import type { CreatorLine, Cursor } from "./ttml-creator-model";

export function detectLineSync(lines: CreatorLine[]) {
  return lines.some(line => line.units.length && line.lineTiming) && !lines.some(hasWordTiming);
}

export function clearAll(lines: CreatorLine[], preserveReadings = false): CreatorLine[] {
  return lines.map((line) => ({
    ...line,
    lineTiming: undefined,
    units: line.units.map(unit => preserveReadings
      ? { ...unit, start: undefined, end: undefined, romanStarts: undefined }
      : { text: unit.text, joined: unit.joined }),
  }));
}

const SHORTEST_MS = 10;

export function moveLineTiming(lines: CreatorLine[], index: number, edge: "start" | "end" | "move",
  time: number, duration: number) {
  const line = lines[index];
  const span = line && lineTimingOnly(line);
  if (!span || line.units.some(timed)) return lines;
  const length = span.end - span.start;
  const low = edge === "end" ? span.start + SHORTEST_MS : 0;
  const limit = duration > 0 ? duration : Infinity;
  const high = edge === "start" ? span.end - SHORTEST_MS : edge === "move" ? limit - length : limit;
  if (high < low) return lines;
  const moved = Math.max(low, Math.min(high, Math.round(time)));
  const start = edge === "end" ? span.start : moved;
  const end = edge === "move" ? start + length : edge === "end" ? moved : span.end;
  return start === span.start && end === span.end ? lines : setLineTiming(lines, index, { start, end });
}

/** Moves one edge of a timed syllable, dragging a neighbour that shares it. */
export function moveEdge(
  lines: CreatorLine[],
  at: Cursor,
  edge: "start" | "end",
  time: number,
  detach = false,
): CreatorLine[] {
  const units = lines[at.line]?.units;
  const unit = units?.[at.unit];
  if (!unit || unit.start === undefined || unit.end === undefined) return lines;
  const before = units[at.unit - 1];
  const after = units[at.unit + 1];
  // Detached, a touching neighbour stays where it is and the edge can only
  // pull away from it, leaving a gap.
  const shared =
    !detach &&
    (edge === "start"
      ? before?.end !== undefined && before.end === unit.start
      : after?.start !== undefined && after.start === unit.end);
  const [low, high] =
    edge === "start"
      ? [
          shared
            ? (before.start ?? 0) + SHORTEST_MS
            : (before?.end ?? before?.start ?? 0),
          unit.end - SHORTEST_MS,
        ]
      : [
          unit.start + SHORTEST_MS,
          shared
            ? (after.end ?? Infinity) - SHORTEST_MS
            : (after?.start ?? Infinity),
        ];
  const moved = Math.round(Math.min(high, Math.max(low, Math.max(0, time))));
  if (moved === unit[edge]) return lines;
  const next = units.slice();
  next[at.unit] = { ...unit, [edge]: moved };
  if (shared) {
    if (edge === "start") next[at.unit - 1] = { ...before, end: moved };
    else next[at.unit + 1] = { ...after, start: moved };
  }
  return lines.with(at.line, { ...lines[at.line], units: next });
}

/**
 * Slides a timed syllable to start at `time`, keeping its length. A
 * neighbour sharing an edge stretches or shrinks with it; any other
 * neighbour stops it.
 */
export function panUnit(
  lines: CreatorLine[],
  at: Cursor,
  time: number,
  detach = false,
): CreatorLine[] {
  const units = lines[at.line]?.units;
  const unit = units?.[at.unit];
  if (!unit || unit.start === undefined || unit.end === undefined) return lines;
  const length = unit.end - unit.start;
  const before = units[at.unit - 1];
  const after = units[at.unit + 1];
  const sharedBefore =
    !detach && before?.end !== undefined && before.end === unit.start;
  const sharedAfter =
    !detach && after?.start !== undefined && after.start === unit.end;
  const low = sharedBefore
    ? (before.start ?? 0) + SHORTEST_MS
    : (before?.end ?? before?.start ?? 0);
  const high =
    (sharedAfter
      ? (after.end ?? Infinity) - SHORTEST_MS
      : (after?.start ?? Infinity)) - length;
  const start = Math.round(Math.min(high, Math.max(low, Math.max(0, time))));
  if (start === unit.start || high < low) return lines;
  const next = units.slice();
  next[at.unit] = { ...unit, start, end: start + length };
  if (sharedBefore) next[at.unit - 1] = { ...before, end: start };
  if (sharedAfter) next[at.unit + 1] = { ...after, start: start + length };
  return lines.with(at.line, { ...lines[at.line], units: next });
}
