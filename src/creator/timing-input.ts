import type { CreatorLine, CreatorUnit, Cursor } from "./ttml-creator-model";
import { hasWordTiming, lineTimingOnly, romanParts } from "./line-timing";
import { sectionStart, voicesOf } from "./song-parts";

export function adjacentLine(lines: CreatorLine[], at: Cursor, step: 1 | -1, sameVocals = false): Cursor | null {
  for (let line = at.line + step; line >= 0 && line < lines.length; line += step) {
    if (lines[line].units.length && (!sameVocals || lines[line].background === lines[at.line]?.background))
      return { line, unit: 0 };
  }
  return null;
}

export function setLineTiming(lines: CreatorLine[], index: number, lineTiming: NonNullable<CreatorLine["lineTiming"]>) {
  const next = lines.slice();
  next[index] = { ...lines[index], lineTiming };
  return next;
}

function startLine(line: CreatorLine, start: number) {
  const end = line.lineTiming?.end;
  return { start, end: end !== undefined && end > start ? end : undefined };
}

/** Line taps never replace authored word timestamps, including unfinished words. */
export function markLine(lines: CreatorLine[], at: Cursor, action: "start" | "next" | "end", time: number) {
  const line = lines[at.line];
  if (!line?.units.length || hasWordTiming(line)) return { lines, cursor: at };
  const start = line.lineTiming?.start;
  if (action === "start" || (action === "next" && start === undefined))
    return { lines: setLineTiming(lines, at.line, startLine(line, time)), cursor: at };
  if (start === undefined || time <= start) return { lines, cursor: at };
  const next = setLineTiming(lines, at.line, { start, end: time });
  const cursor = adjacentLine(lines, at, 1, true);
  if (action === "next" && cursor && !hasWordTiming(lines[cursor.line])) {
    const following = lines[cursor.line];
    next[cursor.line] = { ...following, lineTiming: startLine(following, time) };
  }
  return { lines: next, cursor: cursor ?? at };
}

export function nextCursor(lines: CreatorLine[], at: Cursor, sameVocals = false): Cursor | null {
  const unit = lines[at.line]?.units[at.unit];
  const part = at.part ?? 0;
  if (unit && part + 1 < romanParts(unit).length)
    return { line: at.line, unit: at.unit, part: part + 1 };
  if (at.unit + 1 < (lines[at.line]?.units.length ?? 0))
    return { line: at.line, unit: at.unit + 1 };
  return adjacentLine(lines, at, 1, sameVocals);
}

export function previousCursor(
  lines: CreatorLine[],
  at: Cursor,
): Cursor | null {
  if (at.part) return { ...at, part: at.part - 1 };
  if (at.unit > 0) return { line: at.line, unit: at.unit - 1 };
  const previous = adjacentLine(lines, at, -1);
  return previous && { line: previous.line, unit: lines[previous.line].units.length - 1 };
}

export function clampCursor(lines: CreatorLine[], at: Cursor): Cursor {
  if (!lines.length) return { line: 0, unit: 0 };
  const line = Math.min(Math.max(0, at.line), lines.length - 1);
  const unit = Math.min(
    Math.max(0, at.unit),
    Math.max(0, lines[line].units.length - 1),
  );
  return { line, unit };
}

function patch(
  lines: CreatorLine[],
  at: Cursor,
  change: Partial<CreatorUnit>,
): CreatorLine[] {
  const line = lines[at.line];
  const unit = line?.units[at.unit];
  if (!unit) return lines;
  const next = lines.slice();
  const units = line.units.slice();
  units[at.unit] = { ...unit, ...change };
  next[at.line] = { ...line, units };
  return next;
}

/** Sets when piece `part` of a split reading starts. */
function startPiece(unit: CreatorUnit, part: number, time: number) {
  const starts = Array.from(
    { length: romanParts(unit).length - 1 },
    (_, index) => unit.romanStarts?.[index] ?? null,
  );
  starts[part - 1] = time;
  return { romanStarts: starts };
}

function predictiveStart(lines: CreatorLine[], at: Cursor, time: number) {
  const line = lines[at.line];
  const unit = line.units[at.unit];
  const firstVoice = (entry?: CreatorLine) => entry?.singer ? voicesOf(entry.singer)[0] : undefined;
  const section = sectionStart(lines, at.line);
  const voice = unit.sungBy ?? line.sungBy ?? firstVoice(lines[section]) ?? line.opposite;
  let start = Math.max(0, time - 50);
  let latestStart = -Infinity;
  let open = false;
  const checkTiming = (begin?: number, end?: number) => {
    if (begin === undefined || begin > time) return;
    if (begin >= latestStart) {
      open = end === undefined || (begin === latestStart && open);
      latestStart = begin;
    }
    if (end !== undefined) start = Math.max(start, Math.min(time, end));
  };
  let sectionVoice: string | undefined;
  for (const [lineIndex, each] of lines.entries()) {
    if (each.part) sectionVoice = firstVoice(each);
    if (each.background !== line.background) continue;
    const lineVoice = each.sungBy ?? sectionVoice ?? each.opposite;
    const lineOnly = lineIndex !== at.line ? lineTimingOnly(each) : undefined;
    if (lineOnly) {
      if (lineVoice === voice) checkTiming(lineOnly.start, lineOnly.end);
      continue;
    }
    for (const [index, other] of each.units.entries()) {
      if ((lineIndex === at.line && index === at.unit) || (other.sungBy ?? lineVoice) !== voice) continue;
      checkTiming(other.start, other.end);
    }
    if (start >= time) break;
  }
  return open ? Math.max(0, time) : start;
}

export function markStart(lines: CreatorLine[], at: Cursor, time: number, predictAfterPause = false) {
  const unit = lines[at.line]?.units[at.unit];
  if (!unit) return lines;
  if (at.part) return patch(lines, at, startPiece(unit, at.part, time));
  const start = predictAfterPause ? predictiveStart(lines, at, time) : time;
  return patch(lines, at, {
    start,
    end: unit.end !== undefined && unit.end > Math.max(start, time) ? unit.end : undefined,
  });
}

export function markEnd(
  lines: CreatorLine[],
  at: Cursor,
  time: number,
): { lines: CreatorLine[]; cursor: Cursor } {
  const unit = lines[at.line]?.units[at.unit];
  if (!unit) return { lines, cursor: at };
  const part = at.part ?? 0;
  // Ending a piece before the last starts the next one; the word goes on.
  if (part + 1 < romanParts(unit).length)
    return {
      lines: patch(lines, at, {
        ...(part === 0 && unit.start === undefined && { start: time }),
        ...startPiece(unit, part + 1, time),
      }),
      cursor: nextCursor(lines, at, true) ?? at,
    };
  const start = Math.min(unit.start ?? time, time);
  return {
    lines: patch(lines, at, { start, end: time }),
    cursor: nextCursor(lines, at, true) ?? at,
  };
}

/**
 * Where a tap at `time` lands. A tap earlier than anything already timed
 * on the cursor's line belongs to an earlier line still being timed: the
 * word that line is singing, or the first one after its timed words.
 */
export function timingCursor(
  lines: CreatorLine[],
  at: Cursor,
  time: number,
): Cursor {
  const current = lines[at.line];
  if (!current) return at;
  let earliest: number | undefined;
  for (const { start, end } of current.units) {
    if (start !== undefined) earliest = Math.min(earliest ?? Infinity, start);
    if (end !== undefined) earliest = Math.min(earliest ?? Infinity, end);
  }
  if (earliest === undefined || time >= earliest) return at;

  for (let line = at.line - 1; line >= 0; line--) {
    if (lines[line].background !== current.background) continue;
    const units = lines[line].units;
    // Taps may arrive out of order. Walk backwards to the last word
    // already started, keeping the first untimed word after it.
    let next = -1;
    for (let index = units.length - 1; index >= 0; index--) {
      const { start, end } = units[index];
      if (start === undefined) next = index;
      else if (start <= time) {
        if (end === undefined || end > time) return { line, unit: index };
        return next < 0 ? at : { line, unit: next };
      }
    }
  }
  return at;
}

export function markNext(
  lines: CreatorLine[],
  at: Cursor,
  time: number,
): { lines: CreatorLine[]; cursor: Cursor } {
  const ended = markEnd(lines, at, time);
  const next = ended.cursor;
  if (next === at) return ended;
  return { lines: markStart(ended.lines, next, time), cursor: next };
}

export function clearTiming(lines: CreatorLine[], at: Cursor) {
  return patch(lines, at, {
    start: undefined,
    end: undefined,
    romanStarts: undefined,
  });
}
