import type { CreatorLine, CreatorUnit, Cursor } from "./ttml-creator-model";
import { emptySection, runsOn, sectionFrom, withoutSection } from "./creator-text";
import { parseText } from "./draft-timings";
import type { SongSection } from "./song-parts";
import { divided } from "./unit-splits";
import { inheritOpeningCase, withoutPickedUnits } from "./word-placement";

export function removeLines(
  lines: CreatorLine[],
  picked: ReadonlySet<number>,
): CreatorLine[] {
  const remaining: CreatorLine[] = [];
  let heading: SongSection | undefined;
  for (const [index, line] of lines.entries()) {
    if (line.part && heading) {
      remaining.push(emptySection(heading));
      heading = undefined;
    }
    if (picked.has(index)) {
      heading = sectionFrom(line) ?? heading;
      continue;
    }
    remaining.push(heading ? { ...withoutSection(line), ...heading } : line);
    heading = undefined;
  }
  if (heading) remaining.push(emptySection(heading));
  return remaining;
}

// A replacement can apply to many words. Parse the new text at most once,
// but keep each word's own timing, voice, spacing and punctuation rules.
function replacement(text: string) {
  const trimmed = text.trimEnd();
  let parsed: CreatorUnit[] | undefined;
  return (line: CreatorLine, at: number): CreatorLine | null => {
    const unit = line.units[at];
    const parts = unit.text && trimmed === unit.text
      ? [unit] : (parsed ??= parseText(text.replace(/[()]/g, ""))[0]?.units ?? []);
    const sameText = parts.length === 1 && parts[0].text === unit.text;
    const spaceAfter = parts.length > 0 && trimmed.length !== text.length;
    const following = line.units.at(at + 1);
    const separateNext = spaceAfter && following && (following.joined ||
      (!following.explicitSpace && runsOn(parts.at(-1)?.text ?? "")));
    const trailingSpace = spaceAfter && !following && !line.spaceAfter;
    if (sameText && !separateNext && !trailingSpace) return line;
    const punctuationOnly = parts.length === 1 &&
      parts[0].text.replace(/\p{P}/gu, "") === unit.text.replace(/\p{P}/gu, "");
    const replaced = sameText ? [unit] : punctuationOnly ? [{ ...unit, text: parts[0].text }]
      : divided(unit, parts);
    const units = replaced.length === 1 ? line.units.with(at, replaced[0])
      : line.units.slice(0, at).concat(replaced, line.units.slice(at + 1));
    if (!units.length) return null;
    // Deleting a word's first syllable makes the next syllable start the word.
    const removedWordStart = !replaced.length && !unit.joined;
    const replacedHyphenWithComma = unit.text.endsWith("-") && replaced.at(-1)?.text.endsWith(",");
    const next = at + replaced.length;
    if (separateNext) units[next] = { ...following, joined: false, explicitSpace: true };
    else if (following?.joined && (removedWordStart || replacedHyphenWithComma))
      units[next] = { ...following, joined: false };
    if (units[0].joined) units[0] = { ...units[0], joined: false };
    if (at === 0 && !replaced.length) inheritOpeningCase(line.units, units);
    return { ...line, units, ...(trailingSpace && { spaceAfter: true }) };
  };
}

export function editUnit(lines: CreatorLine[], at: Cursor, text: string): CreatorLine[] {
  const line = lines[at.line];
  if (!line?.units[at.unit]) return lines;
  const edited = replacement(text)(line, at.unit);
  if (edited === line) return lines;
  return edited ? lines.with(at.line, edited) : removeLine(lines, at.line);
}

export function replaceMatching(
  lines: CreatorLine[],
  text: string,
  value: string,
  matchCase: boolean,
): CreatorLine[] {
  const target = matchCase ? text : text.toLowerCase();
  const replace = replacement(value);
  let next = lines;
  let removed: Set<number> | undefined;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    let edited: CreatorLine | null = line;
    // Work backwards so insertions and deletions preserve earlier indices.
    for (let at = line.units.length - 1; at >= 0; at--) {
      const word = line.units[at].text;
      if ((matchCase ? word : word.toLowerCase()) !== target) continue;
      edited = replace(edited, at);
      if (!edited) break;
    }
    if (!edited) (removed ??= new Set()).add(index);
    else if (edited !== line) {
      if (next === lines) next = lines.slice();
      next[index] = edited;
    }
  }
  return removed ? removeLines(next, removed) : next;
}

export function appendWords(
  lines: CreatorLine[],
  lineIndex: number,
  text: string,
): CreatorLine[] {
  const line = lines[lineIndex];
  const clean = text.replace(/[()]/g, "");
  const added = parseText(clean)[0]?.units ?? [];
  const spaceAfter = /\s$/.test(clean);
  if (!line || (!added.length && (!spaceAfter || line.spaceAfter)))
    return lines;
  // A leading | continues the last word as a syllable, as does anything
  // after a word left open with a hyphen.
  const last = line.units[line.units.length - 1];
  if (added.length)
    added[0] = {
      ...added[0],
      joined:
        !!last && !line.spaceAfter && (/^\|/.test(clean) || runsOn(last.text)),
      ...(last && line.spaceAfter && runsOn(last.text) && { explicitSpace: true }),
    };
  const { spaceAfter: _, ...rest } = line;
  const next: CreatorLine = { ...rest, units: [...line.units, ...added] };
  if (spaceAfter || (!added.length && line.spaceAfter)) next.spaceAfter = true;
  return lines.with(lineIndex, next);
}

// Picked words are found by identity, so the copy needs its own words or
// an edit to either line would land on both.
export const insertLineCopies = (lines: CreatorLine[], after: number, copies: readonly CreatorLine[], keepSections = true) => [
  ...lines.slice(0, after + 1),
  ...copies.map((line) => ({ ...(keepSections ? line : withoutSection(line)), units: line.units.map((unit) => ({ ...unit })) })),
  ...lines.slice(after + 1),
];

export const duplicateLine = (lines: CreatorLine[], index: number) =>
  lines[index] ? insertLineCopies(lines, index, [lines[index]], false) : lines;

/** Deletes the picked words and Space blocks in one go. */
export function deletePicked(
  lines: CreatorLine[],
  words: Cursor[],
  gaps: Cursor[],
): CreatorLine[] {
  const gone = new Set<CreatorUnit>();
  const joins = new Set<CreatorUnit>();
  const trailing = new Set<number>();
  for (const { line, unit } of words) {
    const word = lines[line]?.units[unit];
    if (word) gone.add(word);
  }
  for (const { line, unit } of gaps) {
    const units = lines[line]?.units;
    if (units?.[unit]) joins.add(units[unit]);
    else if (units?.length === unit) trailing.add(line);
  }
  const removed = new Set<number>();
  const edited = lines.map((line, index): CreatorLine => {
    const units = withoutPickedUnits(line.units, gone, joins);
    const keepSpace = line.spaceAfter && !trailing.has(index);
    if (units === line.units && (keepSpace || !("spaceAfter" in line))) return line;
    if (gone.has(line.units[0])) inheritOpeningCase(line.units, units);
    if (!units.length && line.units.length) removed.add(index);
    const { spaceAfter, ...rest } = line;
    return keepSpace ? { ...rest, units, spaceAfter: true } : { ...rest, units };
  });
  return removed.size ? removeLines(edited, removed) : edited;
}

export const insertBlankLine = (lines: CreatorLine[], after: number) => [
  ...lines.slice(0, after + 1),
  { units: [], background: false, opposite: false },
  ...lines.slice(after + 1),
];

export const removeLine = (lines: CreatorLine[], index: number) =>
  removeLines(lines, new Set([index]));
