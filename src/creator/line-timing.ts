import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";

/** Shared fast path for preview and export. Split readings need piece timing. */
export function unsplitReading(unit: CreatorUnit) {
  return unit.roman?.includes("|") ? undefined : unit.roman?.trim() || unit.text;
}

/** The pieces a reading is sung in. */
export function romanParts(unit: CreatorUnit) {
  const reading = unit.roman;
  if (!reading) return [];
  const parts: string[] = [];
  let start = 0;
  for (;;) {
    const end = reading.indexOf("|", start);
    const text = reading.slice(start, end < 0 ? reading.length : end).trim();
    if (text) parts.push(text);
    if (end < 0) return parts;
    start = end + 1;
  }
}

/**
 * A timed word's reading piece by piece, each with its own timing. Pieces
 * not yet tapped share the time around them evenly.
 */
export function romanPieces(unit: CreatorUnit, parsed?: string[]) {
  if (unit.start === undefined || unit.end === undefined) return [];
  const parts = parsed ?? romanParts(unit);
  const end = Math.max(unit.start, unit.end);
  if (parts.length <= 1) return [{ text: parts[0] ?? unit.text, start: unit.start, end }];
  // Starts are valid only as a strictly increasing prefix. The first
  // missing or invalid tap leaves the whole remaining run to interpolate.
  const pieces: { text: string; start: number; end: number }[] = [];
  let start = unit.start;
  let index = 0;
  while (index + 1 < parts.length) {
    const next = unit.romanStarts?.[index];
    if (typeof next !== "number" || !(next > start && next < end)) break;
    pieces.push({ text: parts[index++], start, end: next });
    start = next;
  }
  const anchor = start;
  const first = index;
  const step = (end - anchor) / (parts.length - first);
  while (index + 1 < parts.length) {
    const next = anchor + step * (index - first + 1);
    pieces.push({ text: parts[index++], start, end: next });
    start = next;
  }
  pieces.push({ text: parts[index], start, end });
  return pieces;
}

export const timed = (unit: CreatorUnit) =>
  unit.start !== undefined && unit.end !== undefined;

// Review only needs to know whether a saved draft has any finished timing.
export function hasCompletedTiming(lines: CreatorLine[]) {
  return lines.some(line => line.units.length && (line.lineTiming?.end !== undefined || line.units.some(timed)));
}

export function lineTimingOnly(line: CreatorLine) {
  const timing = line.lineTiming;
  if (timing?.end !== undefined && line.units.length && !line.units.every(timed))
    return { start: timing.start, end: timing.end };
}

export const hasWordTiming = (line: CreatorLine) =>
  line.units.some(unit => unit.start !== undefined || unit.end !== undefined);

export function lineSpan(line: CreatorLine, onlyTimed = false) {
  const lineTiming = lineTimingOnly(line);
  if (lineTiming) return lineTiming;
  if (!onlyTimed && line.lineTiming && !hasWordTiming(line))
    return { start: line.lineTiming.start, end: line.lineTiming.start };
  let start: number | undefined;
  let end: number | undefined;
  let lastStart = -Infinity;
  for (const unit of line.units) {
    if (onlyTimed && !timed(unit)) continue;
    if (unit.start !== undefined) {
      start = Math.min(start ?? Infinity, unit.start);
      lastStart = Math.max(lastStart, unit.start);
    }
    if (unit.end !== undefined) end = Math.max(end ?? -Infinity, unit.end);
  }
  return start === undefined ? null : { start, end: end ?? lastStart };
}

export const hasWordRoman = (line: CreatorLine) =>
  line.units.some((unit) => unit.roman);

/** Whether a word's reading stands apart from the reading before it. */
export const readingSpaced = (unit: CreatorUnit, index: number) =>
  index > 0 && (unit.roman ? (unit.romanSpaced ?? !unit.joined) : !unit.joined);

export function lineReading(line: CreatorLine) {
  if (!hasWordRoman(line)) return line.romanization ?? "";
  let result = "";
  for (let index = 0; index < line.units.length; index++) {
    const unit = line.units[index];
    if (readingSpaced(unit, index)) result += " ";
    result += unsplitReading(unit) ?? (romanParts(unit).join("") || unit.text);
  }
  return result;
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  const fraction = millis < 10 ? "00" + millis : millis < 100 ? "0" + millis : millis;
  return `${minutes < 10 ? "0" + minutes : minutes}:${seconds < 10 ? "0" + seconds : seconds}.${fraction}`;
}

/** Text-only review edits can keep the original TTML structure and timecodes. */
export function timedTextEdits(before: CreatorLine[], after: CreatorLine[]) {
  if (before.length !== after.length) return;
  const edits: { start: number; end: number; before: string; after: string }[] = [];
  for (const [lineIndex, from] of before.entries()) {
    const to = after[lineIndex];
    if (from === to) continue;
    const { units: oldUnits, ...oldLine } = from;
    const { units: newUnits, ...newLine } = to;
    if (oldUnits.length !== newUnits.length || JSON.stringify(oldLine) !== JSON.stringify(newLine)) return;
    for (const [unitIndex, previous] of oldUnits.entries()) {
      if (previous === newUnits[unitIndex]) continue;
      const { text: oldText, ...oldUnit } = previous;
      const { text: newText, ...newUnit } = newUnits[unitIndex];
      if (JSON.stringify(oldUnit) !== JSON.stringify(newUnit) || /\s/u.test(oldText + newText)) return;
      if (oldText === newText) continue;
      if (previous.start === undefined || previous.end === undefined) return;
      edits.push({ start: previous.start, end: previous.end, before: oldText, after: newText });
    }
  }
  return edits;
}
