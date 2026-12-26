import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";

/** The pieces a reading is sung in. */
export function romanParts(unit: CreatorUnit) {
  const reading = unit.roman;
  if (!reading) return [];
  if (!reading.includes("|")) {
    const part = reading.trim();
    return part ? [part] : [];
  }
  return reading.split("|").map(part => part.trim()).filter(Boolean);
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
  const starts: number[] = [unit.start];
  for (let index = 1; index < parts.length; index++) {
    const given = unit.romanStarts?.[index - 1];
    starts.push(
      typeof given === "number" && given > starts[index - 1] && given < end
        ? given
        : NaN,
    );
  }
  for (let index = 1; index < starts.length; index++) {
    if (!Number.isNaN(starts[index])) continue;
    let known = index;
    while (known < starts.length && Number.isNaN(starts[known])) known++;
    const to = known < starts.length ? starts[known] : end;
    const step = (to - starts[index - 1]) / (known - index + 1);
    for (let at = index; at < known; at++)
      starts[at] = starts[index - 1] + step * (at - index + 1);
  }
  return parts.map((text, index) => ({
    text,
    start: starts[index],
    end: index + 1 < starts.length ? starts[index + 1] : end,
  }));
}

export const timed = (unit: CreatorUnit) =>
  unit.start !== undefined && unit.end !== undefined;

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
    result += romanParts(unit).join("") || unit.text;
  }
  return result;
}
