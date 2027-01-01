import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { OPPOSITE_PREFIX, parseDraft, sectionFrom, textBody, textUnits, withoutSection } from "./creator-text";
import { hasWordTiming } from "./line-timing";
import { sectionLabel } from "./song-parts";
import { divided } from "./unit-splits";
import { inheritOpeningCase, keepOpeningCase } from "./word-placement";

export function toText(lines: CreatorLine[]): string {
  return lines
    .map((line) => {
      const body = textBody(line);
      const wrapped = line.background ? `(${body})` : body;
      const text = line.opposite ? `${OPPOSITE_PREFIX} ${wrapped}` : wrapped;
      const section = sectionFrom(line);
      if (!section) return text;
      return `[${sectionLabel(section)}]\n${text}`;
    })
    .join("\n");
}

/**
 * Plain text to lines. One lyric line per text line; `|` splits a word into
 * syllables; a line wrapped in parentheses is a background vocal; a `v2:`
 * prefix gives the line to the second singer.
 */
export function parseText(text: string, { bareSections = false, previous }: {
  bareSections?: boolean;
  previous?: CreatorLine[];
} = {}): CreatorLine[] {
  const lines = parseDraft(text, bareSections, !!previous?.length);
  return previous?.length ? keepTimings(previous, lines) : lines;
}

const shape = (line: CreatorLine) => textBody(line).normalize("NFC");

// Most rows in a text edit have identical units. Skip rebuilding and
// normalizing both strings until a segment or separator differs.
function sameBody(a: CreatorLine, b: CreatorLine) {
  if (a.units.length !== b.units.length) return false;
  for (let i = 0; i < a.units.length; i++) {
    const left = a.units[i];
    const right = b.units[i];
    if (left.text !== right.text || (i && left.joined !== right.joined)) return false;
  }
  return true;
}

function timingKey(text: string) {
  const normalized = text.normalize("NFC");
  return normalized.replace(/\p{P}/gu, "").toLowerCase() || normalized;
}

const sameSegment = (a: CreatorUnit, b: CreatorUnit) =>
  a.text === b.text || timingKey(a.text) === timingKey(b.text);

// A change in length shifts the suffix. Only inherit its timing and the
// matching prefix. With equal lengths each position can match independently.
function editedLine(prior: CreatorLine, line: CreatorLine): CreatorLine {
  const previous = prior.units;
  const next = line.units;
  const offset = previous.length - next.length;
  let prefix = 0;
  let suffix = 0;
  if (offset) {
    const limit = Math.min(previous.length, next.length);
    while (prefix < limit && sameSegment(previous[prefix], next[prefix])) prefix++;
    while (suffix < limit - prefix && sameSegment(previous.at(-1 - suffix)!, next.at(-1 - suffix)!)) suffix++;
  }

  const units: CreatorUnit[] = [];
  let allMatch = !offset;
  for (let index = 0; index < next.length; index++) {
    const unit = next[index];
    const inSuffix = index >= next.length - suffix;
    if (offset ? index < prefix || inSuffix : sameSegment(previous[index], unit)) {
      const source = previous[inSuffix ? index + offset : index];
      units.push({ ...source, text: unit.text, joined: unit.joined });
      continue;
    }
    allMatch = false;
    const parts = textUnits(unit.text, false);
    if (!offset && parts.length > 1) {
      divided({ ...previous[index], joined: unit.joined }, parts, units);
    } else {
      if (parts.length) parts[0].joined = unit.joined;
      for (const part of parts) units.push(part);
    }
  }
  if (offset > 0 && suffix === next.length) inheritOpeningCase(previous, units);
  else keepOpeningCase(previous, units, "edit");
  if (allMatch) return { ...withoutSection(prior), ...line, units };
  const edited = { ...line, units };
  return hasWordTiming(edited) ? { ...edited, sungBy: prior.sungBy, direction: prior.direction } : edited;
}

export function keepTimings(
  previous: CreatorLine[],
  next: CreatorLine[],
  vocals: "previous" | "imported" = "previous",
): CreatorLine[] {
  const editing = vocals === "previous";
  const aligned = editing && previous.length === next.length;
  const keys: string[] = [];
  const matches = new Array<CreatorLine | undefined>(next.length);
  const pool = new Map<string, number[]>();
  // Before the first difference, both modes consume the first occurrence.
  let prefix = 0;
  while (prefix < previous.length && prefix < next.length && sameBody(previous[prefix], next[prefix])) {
    matches[prefix] = previous[prefix];
    prefix++;
  }
  // Reserve unchanged occurrences before matching moved lines. Push in
  // reverse so popping always takes the earliest unclaimed occurrence.
  for (let i = previous.length - 1; i >= prefix; i--) {
    const line = previous[i];
    if (aligned && sameBody(line, next[i])) {
      matches[i] = line;
      continue;
    }
    const key = shape(line);
    if (aligned) {
      keys[i] = shape(next[i]);
      if (key === keys[i]) {
        matches[i] = line;
        continue;
      }
    }
    const queue = pool.get(key);
    if (queue) queue.push(i);
    else pool.set(key, [i]);
  }

  const moved = aligned ? new Uint8Array(next.length) : undefined;
  for (let i = prefix; i < next.length; i++) {
    if (matches[i]) continue;
    const source = pool.get(keys[i] ?? shape(next[i]))?.pop();
    if (source === undefined) continue;
    matches[i] = previous[source];
    if (moved) moved[source] = 1;
  }
  return next.map((line, index) => {
    const match = matches[index];
    if (!editing) return match ? applyImportedTimings(line, match) : line;
    if (match) {
      const base = "part" in match || "singer" in match ? withoutSection(match) : match;
      return { ...base, ...line, units: match.units };
    }
    let prior = moved && !moved[index] ? previous[index] : undefined;
    // Inserting or deleting lines breaks positional matching. After reserving
    // exact matches, a lowercased opening can still identify its original row.
    if (!aligned) {
      const key = shape(line);
      const upper = key.replace(/^\P{L}*\p{Ll}/u, start => start.toUpperCase());
      const source = upper !== key ? pool.get(upper)?.pop() : undefined;
      if (source !== undefined) prior = previous[source];
    }
    return prior ? editedLine(prior, line) : { ...line, units: textUnits(textBody(line), false) };
  });
}

function applyImportedTimings(line: CreatorLine, match: CreatorLine): CreatorLine {
  // A unit holding a space or "|" reads back as several. Keep its original boundaries.
  const units = line.units.length !== match.units.length
    ? match.units.map(unit => ({ ...unit, sungBy: undefined }))
    : line.units.map((unit, i) => {
        const prior = match.units[i];
        const timed = { ...unit, start: prior.start, end: prior.end };
        if (prior.explicitLowercase) timed.explicitLowercase = true;
        if (prior.roman) {
          timed.roman = prior.roman;
          timed.romanAuto = prior.romanAuto;
        }
        return timed;
      });
  return {
    ...line,
    direction: match.direction,
    translation: match.translation,
    romanization: match.romanization,
    ...(match.lineTiming && { lineTiming: match.lineTiming }),
    units,
  };
}
