import type { CreatorLine, CreatorUnit, Cursor } from "./ttml-creator-model";
import { emptySection, runsOn, sectionFrom, withoutSection } from "./creator-text";
import { parseText } from "./draft-timings";
import type { SongSection } from "./song-parts";
import { divided } from "./unit-splits";
import { inheritOpeningCase, keepOpeningCase, withoutPickedUnits } from "./word-placement";

export function removeLines(
  lines: CreatorLine[],
  picked: ReadonlySet<number>,
): CreatorLine[] {
  if (picked.size === 1) return removeLine(lines, picked.values().next().value!);
  // For a small selection, compact just the edited range in a copy.
  // When most rows go, collect the survivors in one pass instead.
  const dense = picked.size * 2 > lines.length;
  const remaining: CreatorLine[] = dense ? [] : lines.slice();
  let write = dense ? 0 : lines.length;
  let end = dense ? lines.length : 0;
  if (!dense) {
    for (const index of picked) {
      if (!lines[index]) continue;
      if (index < write) write = index;
      if (index >= end) end = index + 1;
    }
    if (!end) return remaining;
    // Include one surviving row in case it inherits a heading.
    if (end < lines.length) end++;
  }
  // An inherited heading uses a deleted slot or shares a surviving row,
  // so the write cursor never overtakes the read cursor.
  let heading: SongSection | undefined;
  for (let index = write; index < end; index++) {
    const line = lines[index];
    if (line.part && heading) {
      remaining[write++] = emptySection(heading);
      heading = undefined;
    }
    if (picked.has(index)) {
      if (line.part) heading = sectionFrom(line);
      continue;
    }
    remaining[write++] = heading ? { ...withoutSection(line), ...heading } : line;
    heading = undefined;
  }
  if (heading) remaining[write++] = emptySection(heading);
  if (!dense) {
    if (end < lines.length) remaining.copyWithin(write, end);
    remaining.length -= end - write;
  }
  return remaining;
}

// A replacement can apply to many words. Parse the new text at most once,
// but keep each word's own timing, voice, spacing and punctuation rules.
function replacement(text: string) {
  const trimmed = text.trimEnd();
  let parsed: CreatorUnit[] | undefined;
  return (unit: CreatorUnit, following?: CreatorUnit, spaceAfter?: boolean) => {
    const parts = unit.text && trimmed === unit.text
      ? [unit] : (parsed ??= parseText(text.replace(/[()]/g, ""))[0]?.units ?? []);
    const sameText = parts.length === 1 && parts[0].text === unit.text;
    const spaced = parts.length > 0 && trimmed.length !== text.length;
    const separateNext = spaced && following && (following.joined ||
      (!following.explicitSpace && runsOn(parts.at(-1)?.text ?? "")));
    const trailingSpace = spaced && !following && !spaceAfter;
    if (sameText && !separateNext && !trailingSpace) return;
    const sameWord = parts.length === 1 &&
      parts[0].text.replace(/\p{P}/gu, "").toLowerCase() === unit.text.replace(/\p{P}/gu, "").toLowerCase();
    const units = sameText ? [unit] : sameWord ? [{ ...unit, text: parts[0].text }]
      : divided(unit, parts);
    // Deleting a word's first syllable makes the next syllable start the word.
    const removedWordStart = !units.length && !unit.joined;
    const replacedHyphenWithComma = unit.text.endsWith("-") && units.at(-1)?.text.endsWith(",");
    const next = separateNext ? { ...following, joined: false, explicitSpace: true }
      : following?.joined && (removedWordStart || replacedHyphenWithComma) ? { ...following, joined: false }
      : undefined;
    return { units, next, trailingSpace };
  };
}

function editedLine(line: CreatorLine, units: CreatorUnit[], removedFirst: boolean, trailingSpace: boolean) {
  if (units[0].joined) units[0] = { ...units[0], joined: false };
  if (removedFirst) inheritOpeningCase(line.units, units);
  else keepOpeningCase(line.units, units, "edit");
  return { ...line, units, ...(trailingSpace && { spaceAfter: true }) };
}

export function editUnit(lines: CreatorLine[], at: Cursor, text: string): CreatorLine[] {
  const line = lines[at.line];
  const unit = line?.units[at.unit];
  if (!unit) return lines;
  const edit = replacement(text)(unit, line.units[at.unit + 1], line.spaceAfter);
  if (!edit) return lines;
  const units = edit.units.length === 1 ? line.units.with(at.unit, edit.units[0])
    : line.units.slice(0, at.unit).concat(edit.units, line.units.slice(at.unit + 1));
  if (!units.length) return removeLine(lines, at.line);
  if (edit.next) units[at.unit + edit.units.length] = edit.next;
  return lines.with(at.line, editedLine(line, units, at.unit === 0 && !edit.units.length, edit.trailingSpace));
}

export function replaceMatching(
  lines: CreatorLine[],
  text: string,
  value: string,
  matchCase: boolean,
): CreatorLine[] {
  const target = matchCase ? text : text.toLowerCase();
  const replace = replacement(value);
  function previousMatch(units: CreatorUnit[], before: number) {
    for (let i = before - 1; i >= 0; i--) {
      const word = units[i].text;
      if ((matchCase ? word : word.toLowerCase()) === target) return i;
    }
    return -1;
  }
  let next = lines;
  let removed: Set<number> | undefined;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    // Spacing depends on the next surviving word. Build the suffix backwards
    // so each edit sees its final neighbour, even across deletions.
    let suffix: CreatorUnit[] | undefined;
    let trailingSpace = false;
    let removedFirst = false;
    let end = line.units.length;
    for (let at = previousMatch(line.units, end); at >= 0; at = previousMatch(line.units, at)) {
      const following = at + 1 === end && suffix ? suffix.at(-1) : line.units[at + 1];
      const edit = replace(line.units[at], following, line.spaceAfter);
      if (!edit) continue;
      suffix ??= [];
      for (let i = end - 1; i > at; i--) suffix.push(line.units[i]);
      if (edit.next) suffix[suffix.length - 1] = edit.next;
      for (let i = edit.units.length - 1; i >= 0; i--) suffix.push(edit.units[i]);
      end = at;
      trailingSpace ||= edit.trailingSpace;
      removedFirst = at === 0 && !edit.units.length;
    }
    if (!suffix) continue;
    for (let i = end - 1; i >= 0; i--) suffix.push(line.units[i]);
    if (!suffix.length) (removed ??= new Set()).add(index);
    else {
      if (next === lines) next = lines.slice();
      next[index] = editedLine(line, suffix.reverse(), removedFirst, trailingSpace);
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
export const insertLineCopies = (lines: CreatorLine[], after: number, copies: readonly CreatorLine[], keepSections = true) => {
  const added = copies.map(line => ({
    ...(keepSections ? line : withoutSection(line)),
    units: line.units.map(unit => ({ ...unit })),
  }));
  // Large pastes can exceed the engine's call argument limit.
  if (added.length <= 1024) return lines.toSpliced(after + 1, 0, ...added);
  return lines.slice(0, after + 1).concat(added, lines.slice(after + 1));
};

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

export const insertBlankLine = (lines: CreatorLine[], after: number) =>
  lines.toSpliced(after + 1, 0, { units: [], background: false, opposite: false });

export function removeLine(lines: CreatorLine[], index: number) {
  const line = lines[index];
  if (!line) return lines.slice();
  const heading = sectionFrom(line);
  if (!heading) return lines.toSpliced(index, 1);
  const next = lines[index + 1];
  if (!next || next.part) return lines.with(index, emptySection(heading));
  return lines.toSpliced(index, 2, { ...withoutSection(next), ...heading });
}
