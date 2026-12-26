import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { parseDraft, textBody, textUnits, withoutSection } from "./creator-text";
import { hasWordTiming } from "./line-timing";
import { divided } from "./unit-splits";
import { inheritOpeningCase } from "./word-placement";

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

// Re-split only new text. Preserve the timing and reading of untouched
// segments on either side of an edit, even when words were added or removed.
function editedLine(prior: CreatorLine, line: CreatorLine): CreatorLine {
  const previous = prior.units;
  const next = line.units;
  const key = (unit: CreatorUnit) => {
    const text = unit.text.normalize("NFC");
    return text.replace(/\p{P}/gu, "").toLowerCase() || text;
  };
  const before = previous.map(key);
  const after = next.map(key);
  let left = 0;
  let right = 0;
  const limit = Math.min(previous.length, next.length);
  while (left < limit && before[left] === after[left]) left++;
  while (right < limit - left && before.at(-right - 1) === after.at(-right - 1)) right++;
  const offset = previous.length - next.length;
  const units = next.flatMap((unit, index): CreatorUnit[] => {
    const inSuffix = index >= next.length - right;
    const source = inSuffix ? index + offset : index;
    if ((!offset || index < left || inSuffix) && before[source] === after[index]) {
      return [{ ...previous[source], text: unit.text, joined: unit.joined }];
    }
    const parts = textUnits(unit.text, false);
    if (!offset && parts.length > 1) {
      return divided({ ...previous[index], joined: unit.joined }, parts);
    }
    return parts.map((part, i) => i ? part : { ...part, joined: unit.joined });
  });
  if (offset > 0 && right === next.length) inheritOpeningCase(previous, units);
  if (!offset && left === limit) return { ...withoutSection(prior), ...line, units };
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
    const prior = moved && !moved[index] ? previous[index] : undefined;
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
