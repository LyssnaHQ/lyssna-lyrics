import type { CreatorLine, CreatorUnit, Cursor } from "./ttml-creator-model";
import { romanParts } from "./line-timing";
import { cutAt, suggestSplit } from "./ttml-syllables";
import { wordBounds } from "./word-placement";

function replaceUnits(lines: CreatorLine[], index: number, start: number, end: number, parts: CreatorUnit[]) {
  const line = lines[index];
  const units = line.units.slice(0, start).concat(parts, line.units.slice(end));
  const next = lines.slice();
  next[index] = { ...line, units };
  return next;
}

// Plain strings are syllables. Parsed edits can mix syllables and separate words.
export function divided(
  unit: CreatorUnit,
  parts: string[] | CreatorUnit[],
  output: CreatorUnit[] = [],
): CreatorUnit[] {
  const { start, end } = unit;
  let boundary = start;
  let lowercase = unit.explicitLowercase && typeof parts[0] === "string";
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const next = i === parts.length - 1 ? end
      : start === undefined || end === undefined ? undefined
      : Math.round(start + ((end - start) * (i + 1)) / parts.length);
    const piece: CreatorUnit = {
      text: typeof part === "string" ? part : part.text,
      joined: i === 0 ? unit.joined : typeof part === "string" || part.joined,
      sungBy: unit.sungBy,
    };
    if (!i && unit.explicitSpace) piece.explicitSpace = true;
    if (lowercase && /\p{L}/u.test(piece.text)) {
      piece.explicitLowercase = true;
      lowercase = false;
    }
    piece.start = boundary;
    piece.end = next;
    output.push(piece);
    boundary = next;
  }
  return output;
}

export function splitUnit(
  lines: CreatorLine[],
  at: Cursor,
  parts: string[],
): CreatorLine[] {
  const unit = lines[at.line]?.units[at.unit];
  const kept = parts.filter(Boolean);
  if (!unit || kept.length < 2) return lines;
  return replaceUnits(lines, at.line, at.unit, at.unit + 1, divided(unit, kept));
}

export function splitMatching(
  lines: CreatorLine[],
  text: string,
  cut: (unit: CreatorUnit, units: CreatorUnit[], index: number) => string[],
  ignoreCase: boolean,
): CreatorLine[] {
  const target = ignoreCase ? text.toLowerCase() : text;
  return lines.map(line => {
    const units: CreatorUnit[] = [];
    for (const [index, unit] of line.units.entries()) {
      if ((ignoreCase ? unit.text.toLowerCase() : unit.text) === target) {
        const parts = cut(unit, line.units, index).filter(Boolean);
        if (parts.length > 1) {
          divided(unit, parts, units);
          continue;
        }
      }
      units.push(unit);
    }
    return { ...line, units };
  });
}

// Each reading contributes its internal taps. Between readings, the next
// contributing unit's start supplies the tap, even across empty readings.
function mergeUnits(units: CreatorUnit[]): CreatorUnit {
  const first = units[0];
  if (units.length === 1) return first;
  let text = first.text;
  let start = first.start;
  let end = first.end;
  let auto = true;
  const readings: string[] = [];
  const romanStarts: (number | null)[] = [];
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (i) text += (unit.joined ? "" : " ") + unit.text;
    start ??= unit.start;
    end = unit.end ?? end;
    if (unit.roman) {
      const parts = romanParts(unit);
      for (let j = 0; j < parts.length; j++) {
        if (readings.length) romanStarts.push((j ? unit.romanStarts?.[j - 1] : unit.start) ?? null);
        readings.push(parts[j]);
      }
    }
    // A merged prefix without a reading loses its automatic flag.
    if (!unit.romanAuto || (i && !readings.length)) auto = false;
  }
  return {
    text,
    joined: first.joined,
    ...(first.explicitSpace && { explicitSpace: true }),
    ...(units.find(unit => /\p{L}/u.test(unit.text))?.explicitLowercase && { explicitLowercase: true }),
    ...(readings.length && { roman: readings.join("|") }),
    ...(romanStarts.some(tap => tap !== null) && { romanStarts }),
    ...(auto && { romanAuto: true }),
    ...(first.romanSpaced !== undefined && { romanSpaced: first.romanSpaced }),
    ...(start !== undefined && { start }),
    ...(end !== undefined && { end }),
    ...(first.sungBy && { sungBy: first.sungBy }),
  };
}

/** Combines adjacent segments into one timed unit, preserving the lyric text. */
export function mergeSegments(lines: CreatorLine[], at: Cursor, count: number): CreatorLine[] {
  const units = lines[at.line]?.units.slice(at.unit, at.unit + count);
  if (count < 2 || units?.length !== count) return lines;
  return replaceUnits(lines, at.line, at.unit, at.unit + count, [mergeUnits(units)]);
}

export function mergeNext(lines: CreatorLine[], at: Cursor): CreatorLine[] {
  return mergeSegments(lines, at, 2);
}

export function splitDetails(units: CreatorUnit[], index: number) {
  const { start, end } = wordBounds(units, index);
  const pieces = units.slice(start, end);
  let offset = 0;
  const cuts: number[] = [];
  for (let i = 0; i < pieces.length - 1; i++) {
    for (const _ of pieces[i].text) offset++;
    cuts.push(offset);
  }
  return { start, end, pieces, cuts, word: mergeUnits(pieces) };
}

// A beat can also spell an unrelated dictionary word. Project only the
// full word's boundaries onto the selected beat.
export function suggestUnitSplit(units: CreatorUnit[], index: number) {
  if (!units[index].joined && !units[index + 1]?.joined) return suggestSplit(units[index].text);
  const { start, cuts, word } = splitDetails(units, index);
  const offset = cuts[index - start - 1] ?? 0;
  const limit = cuts[index - start] ?? Infinity;
  return suggestSplit(word.text).filter(at => at > offset && at < limit).map(at => at - offset);
}

export function adjustSplit(lines: CreatorLine[], at: Cursor, offsets: number[]) {
  const line = lines[at.line];
  const { start, end, pieces, cuts, word } = splitDetails(line.units, at.unit);
  const parts = cutAt(word.text, offsets);
  // Moving cuts without changing the syllable count only changes text.
  if (parts.length === pieces.length) {
    const adjusted = pieces.map((unit, i) => ({ ...unit, text: parts[i] }));
    return replaceUnits(lines, at.line, start, end, adjusted);
  }

  // Unchanged cuts anchor the surrounding timings.
  const positions = new Map<number, number>();
  for (let i = offsets.length - 1; i >= 0; i--) positions.set(offsets[i], i);
  const adjusted: CreatorUnit[] = [];
  let from = 0;
  let next = 0;
  for (let i = 0; i < pieces.length; i++) {
    const stop = i === pieces.length - 1 ? parts.length - 1 : positions.get(cuts[i]);
    if (stop === undefined) continue;
    const texts = parts.slice(next, stop + 1);
    if (i - from + 1 === texts.length) {
      for (let j = 0; j < texts.length; j++) adjusted.push({ ...pieces[from + j], text: texts[j] });
    } else {
      const merged = !from && i === pieces.length - 1 ? word : mergeUnits(pieces.slice(from, i + 1));
      const replacement = divided(merged, texts);
      const readings = romanParts(merged);
      let first = 0;
      for (const [j, piece] of replacement.entries()) {
        const limit = Math.round(readings.length * (j + 1) / replacement.length);
        if (limit <= first) continue;
        piece.roman = readings.slice(first, limit).join("|");
        piece.romanAuto = merged.romanAuto;
        piece.romanSpaced = first === 0 ? merged.romanSpaced : false;
        piece.romanStarts = merged.romanStarts?.slice(first, limit - 1);
        first = limit;
      }
      adjusted.push(...replacement);
    }
    from = i + 1;
    next = stop + 1;
  }
  return replaceUnits(lines, at.line, start, end, adjusted);
}
