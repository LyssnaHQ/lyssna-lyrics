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

function copyWord(lines: CreatorLine[], at: Cursor, previous?: Cursor) {
  const line = lines[at.line];
  const original = line?.units[at.unit];
  if (!original) return;
  // markNext can reuse the draft and line already copied by markEnd.
  const next = previous ? lines : lines.slice();
  if (previous?.line !== at.line) next[at.line] = { ...line, units: line.units.slice() };
  const unit = { ...original };
  next[at.line].units[at.unit] = unit;
  return { next, unit };
}

/** Sets when a piece of a split reading starts on a copied word. */
function startPiece(unit: CreatorUnit, part: number, time: number) {
  const starts: (number | null)[] = [];
  const count = romanParts(unit).length - 1;
  for (let i = 0; i < count; i++) starts.push(unit.romanStarts?.[i] ?? null);
  starts[part - 1] = time;
  unit.romanStarts = starts;
}

function predictiveStart(lines: CreatorLine[], at: Cursor, time: number) {
  const line = lines[at.line];
  const unit = line.units[at.unit];
  // Repeated sections often share the same singer list.
  let singer: string | undefined;
  let first: string | undefined;
  const firstVoice = (entry?: CreatorLine) => {
    if (entry?.singer !== singer) {
      singer = entry?.singer;
      first = singer ? voicesOf(singer)[0] : undefined;
    }
    return first;
  };
  const voice = unit.sungBy ?? line.sungBy ?? firstVoice(lines[sectionStart(lines, at.line)]) ?? line.opposite;
  let start = Math.max(0, time - 50);
  let latestStart = -Infinity;
  let open = false;
  const checkTiming = (begin?: number, end?: number) => {
    if (begin === undefined || begin > time) return;
    if (begin >= latestStart) {
      open = end === undefined || (begin === latestStart && open);
      latestStart = begin;
    }
    if (end === undefined || end <= start) return;
    start = Math.max(start, Math.min(time, end));
  };
  let sectionVoice: string | undefined;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const each = lines[lineIndex];
    if (each.part) sectionVoice = firstVoice(each);
    if (each.background !== line.background) continue;
    const lineVoice = each.sungBy ?? sectionVoice ?? each.opposite;
    const lineOnly = lineIndex !== at.line ? lineTimingOnly(each) : undefined;
    if (lineOnly) {
      if (lineVoice === voice) checkTiming(lineOnly.start, lineOnly.end);
      continue;
    }
    const skip = lineIndex === at.line ? at.unit : -1;
    for (let index = 0; index < each.units.length; index++) {
      const other = each.units[index];
      if (index === skip || (other.sungBy ?? lineVoice) !== voice) continue;
      checkTiming(other.start, other.end);
    }
    if (start >= time) break;
  }
  return open ? Math.max(0, time) : start;
}

function startWord(unit: CreatorUnit, time: number, start = time) {
  unit.start = start;
  unit.end = unit.end !== undefined && unit.end > Math.max(start, time) ? unit.end : undefined;
}

export function markStart(lines: CreatorLine[], at: Cursor, time: number, predictAfterPause = false) {
  const edit = copyWord(lines, at);
  if (!edit) return lines;
  const { next, unit } = edit;
  if (at.part) startPiece(unit, at.part, time);
  else startWord(unit, time, predictAfterPause ? predictiveStart(lines, at, time) : time);
  return next;
}

export function markEnd(
  lines: CreatorLine[],
  at: Cursor,
  time: number,
): { lines: CreatorLine[]; cursor: Cursor } {
  const edit = copyWord(lines, at);
  if (!edit) return { lines, cursor: at };
  const { next, unit } = edit;
  const cursor = nextCursor(lines, at, true) ?? at;
  // Ending a piece before the last starts the next one. The word goes on.
  if (cursor !== at && cursor.part !== undefined) {
    if (cursor.part === 1 && unit.start === undefined) unit.start = time;
    startPiece(unit, cursor.part, time);
  } else {
    unit.start = Math.min(unit.start ?? time, time);
    unit.end = time;
  }
  return { lines: next, cursor };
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
  // A split reading already advanced in markEnd.
  if (next !== at && !next.part) {
    const edit = copyWord(ended.lines, next, at);
    if (edit) startWord(edit.unit, time);
  }
  return ended;
}

export function clearTiming(lines: CreatorLine[], at: Cursor) {
  const edit = copyWord(lines, at);
  if (!edit) return lines;
  const { next, unit } = edit;
  unit.start = undefined;
  unit.end = undefined;
  unit.romanStarts = undefined;
  return next;
}
