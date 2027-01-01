import type { CreatorLine, CreatorUnit, Cursor } from "./ttml-creator-model";
import { noWords, selectedUnitsByLine } from "./creator-selection";
import { joinText } from "../lyssna/word-groups";

export function wordBounds(units: CreatorUnit[], index: number) {
  let start = index;
  while (start > 0 && units[start].joined) start--;
  let end = index + 1;
  while (end < units.length && units[end].joined) end++;
  return { start, end };
}

export function toggleJoin(lines: CreatorLine[], at: Cursor): CreatorLine[] {
  const line = lines[at.line];
  const unit = line?.units[at.unit];
  if (!at.unit || !unit) return lines;
  const result = lines.slice();
  const units = line.units.slice();
  units[at.unit] = { ...unit, joined: !unit.joined };
  result[at.line] = { ...line, units };
  return result;
}

/** Removes the Space blocks before each `unit`; past the last word, the
 * trailing space. */
export function removeSpaces(
  lines: CreatorLine[],
  gaps: Cursor[],
): CreatorLine[] {
  const result = lines.slice();
  for (const [index, here] of selectedUnitsByLine(gaps)) {
    if (!lines[index]) continue;
    const { spaceAfter, ...rest } = lines[index];
    const units = rest.units.slice();
    for (const position of here) {
      if (position && units[position])
        units[position] = { ...units[position], joined: true };
    }
    const next: CreatorLine = { ...rest, units };
    if (spaceAfter && !here.has(units.length)) next.spaceAfter = true;
    result[index] = next;
  }
  return result;
}

/**
 * `units` less `gone`. A syllable left behind starts its own word when the
 * word it belonged to lost its first syllable; `joins` lose their space.
 */
export function withoutPickedUnits(
  units: CreatorUnit[],
  gone: ReadonlySet<CreatorUnit>,
  joins?: ReadonlySet<CreatorUnit>,
) {
  // Preserve unchanged arrays so row and timing caches stay valid. Once a
  // change is found, copy the untouched prefix and edit only the new array.
  let kept: CreatorUnit[] | undefined;
  let parted = false;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (gone.has(unit)) {
      kept ??= units.slice(0, i);
      if (!unit.joined) parted = true;
      continue;
    }
    const joined = (kept?.length ?? i) > 0 && ((unit.joined && !parted) || !!joins?.has(unit));
    if (joined !== unit.joined) {
      kept ??= units.slice(0, i);
      kept.push({ ...unit, joined });
    } else kept?.push(unit);
    parted = false;
  }
  return kept ?? units;
}

const capitalised = (unit?: CreatorUnit) =>
  !!unit && /^\P{L}*[\p{Lu}\p{Lt}]/u.test(unit.text);

const hasLetter = (unit: CreatorUnit) => /\p{L}/u.test(unit.text);
const startsLowercase = (unit: CreatorUnit) => /^\P{L}*\p{Ll}/u.test(unit.text);

function openingWord(units: CreatorUnit[], at: number) {
  const { start, end } = wordBounds(units, at);
  return joinText(units, start, end).replace(/\p{P}/gu, "");
}

// Only direct edits establish intent. Rebuilding the same word with different
// syllable boundaries can carry an existing choice into the new units.
export function keepOpeningCase(before: CreatorUnit[], units: CreatorUnit[], source: "edit" | "draft") {
  const at = units.findIndex(hasLetter);
  const unit = units[at];
  if (!unit || unit === before[at]) return;
  if (startsLowercase(unit)) {
    if (unit.explicitLowercase) return;
    const first = before.findIndex(hasLetter);
    const previous = before[first];
    if ((source === "edit" && capitalised(previous)) ||
        (previous?.explicitLowercase && openingWord(before, first) === openingWord(units, at)))
      units[at] = { ...unit, explicitLowercase: true };
  } else if (unit.explicitLowercase) {
    const { explicitLowercase, ...rest } = unit;
    units[at] = rest;
  }
}

export function overridesOpeningCase(before: CreatorUnit[], units: CreatorUnit[]) {
  const at = before.findIndex(hasLetter);
  const unit = before[at];
  return unit?.explicitLowercase && startsLowercase(unit) && capitalised(units[at]);
}

function cased(unit: CreatorUnit, upper: boolean): CreatorUnit {
  if (upper && unit.explicitLowercase) return unit;
  // "I" and acronyms keep their capitals in the middle of a line.
  if (
    !upper &&
    (/^\P{L}*I(?!\p{L})/u.test(unit.text) ||
      (unit.text.match(/\p{Lu}/gu)?.length ?? 0) > 1)
  )
    return unit;
  const text = unit.text.replace(/\p{L}/u, (letter) =>
    upper ? letter.toUpperCase() : letter.toLowerCase(),
  );
  return text === unit.text ? unit : { ...unit, text };
}

export function inheritOpeningCase(before: CreatorUnit[], units: CreatorUnit[]) {
  if (units.length && capitalised(before[0])) units[0] = cased(units[0], true);
}

// Only syllables that used to start a line can need lowering after a move.
function lowerOpenings(units: CreatorUnit[], at: number, openings: number[]) {
  for (const offset of openings) {
    const spot = at + offset;
    if (spot > 0 && units[spot]) units[spot] = cased(units[spot], false);
  }
}

type Placement = {
  words: CreatorUnit[];
  openings: number[];
  capital: boolean;
};

function recase(
  before: CreatorUnit[],
  units: CreatorUnit[],
  at: number,
  lostOpening: boolean,
  { words, openings, capital }: Placement,
) {
  if (at === 0 && !before.length) {
    if (capital) units[0] = cased(units[0], true);
  } else if (at === 0) {
    const displaced = units[words.length];
    if (!lostOpening && capitalised(displaced)) {
      units[0] = cased(units[0], true);
      units[words.length] = cased(displaced, false);
    }
  } else if (lostOpening) inheritOpeningCase(before, units);
  if (at >= 0) lowerOpenings(units, at, openings);
}

/** `to.unit` is a word boundary in the target line, counted before the move. */
export function moveWord(
  lines: CreatorLine[],
  from: Cursor,
  to: Cursor,
): CreatorLine[] {
  const source = lines[from.line];
  const target = lines[to.line];
  if (!source?.units[from.unit] || !target) return lines;
  const { start, end } = wordBounds(source.units, from.unit);
  const same = from.line === to.line;
  if (same && to.unit >= start && to.unit <= end) return lines;
  const word = source.units.slice(start, end);
  const lostOpening = word.includes(target.units[0]);
  const lostSource = !same && word.includes(source.units[0]);
  const kept = source.units.filter((_, index) => index < start || index >= end);
  if (kept[0]) kept[0] = { ...kept[0], joined: false };
  const into = same ? kept : target.units;
  const at = same && to.unit > start ? to.unit - word.length : to.unit;
  // Dropped between two syllables, it becomes a syllable of that word.
  word[0] = { ...word[0], joined: !!into[at]?.joined };
  const placed = into.slice(0, at).concat(word, into.slice(at));
  if (lostSource) inheritOpeningCase(source.units, kept);
  recase(target.units, placed, at, lostOpening, {
    words: word,
    openings: start === 0 ? [0] : [],
    capital: capitalised(source.units[0]),
  });
  return lines
    .map((line, index) =>
      index === to.line
        ? {
            ...line,
            units: same ? placed : dropEndComma(placed),
            ...(!target.units.length && source.background
              ? { background: true }
              : {}),
          }
        : index === from.line
          ? { ...line, units: dropEndComma(kept) }
          : line,
    )
    .filter((line) => line.units.length || line.part);
}

const comparePosition = (a: Cursor, b: Cursor) => a.line - b.line || a.unit - b.unit;

// Range selections already follow reading order. Only sort a copy for
// out-of-order picks, keeping the original selection anchor intact.
export function inReadingOrder(from: Cursor[]) {
  for (let i = 1; i < from.length; i++) {
    if (comparePosition(from[i - 1], from[i]) > 0) return from.slice().sort(comparePosition);
  }
  return from;
}

export function firstAdjacentWord(selected: Cursor[], line: number) {
  if (!selected.length || selected.some(part => part.line !== line)) return;
  const ordered = inReadingOrder(selected);
  const first = ordered[0];
  if (ordered.every((part, i) => part.unit === first.unit + i)) return first;
}

// The spectrogram and word menu share the same selection. Count each
// split word once, even when only some of its syllables were picked.
export function createGapLookup(lines: CreatorLine[], group: Cursor[], inGroup: (at: Cursor) => boolean) {
  let gaps: Cursor[] | undefined;
  return (at: Cursor) => {
    if (group.length < 2 || !inGroup(at)) return noWords;
    if (gaps) return gaps;
    gaps = [];
    let previousLine = -1, previousEnd = 0;
    for (const { line, unit } of inReadingOrder(group)) {
      const units = lines[line]?.units;
      if (!units?.[unit] || (line === previousLine && unit < previousEnd)) continue;
      const { start, end } = wordBounds(units, unit);
      if (line === previousLine && start === previousEnd) gaps.push({ line, unit: start });
      previousLine = line;
      previousEnd = end;
    }
    return gaps;
  };
}

function gather(lines: CreatorLine[], from: Cursor[]) {
  const taken = new Set<CreatorUnit>();
  const words: CreatorUnit[] = [];
  const openings: number[] = [];
  let capital = false;
  let previous: Cursor | null = null;
  for (const at of inReadingOrder(from)) {
    const unit = lines[at.line]?.units[at.unit];
    if (!unit || taken.has(unit)) continue;
    // Syllables picked side by side stay one word; anything else moves as
    // its own word.
    const follows = previous?.line === at.line && previous.unit === at.unit - 1;
    if (!words.length) capital = capitalised(lines[at.line].units[0]);
    if (at.unit === 0) openings.push(words.length);
    taken.add(unit);
    words.push(follows ? unit : { ...unit, joined: false });
    previous = at;
  }
  return { taken, words, openings, capital };
}

/** Moves several words, kept in reading order, to before `to.unit`. */
export function moveWords(
  lines: CreatorLine[],
  from: Cursor[],
  to: Cursor,
): CreatorLine[] {
  if (!lines[to.line]) return lines;
  if (from.every(at => at.line === to.line)) {
    const spots = new Set<number>();
    let first = Infinity, last = -Infinity;
    for (const { unit } of from) {
      spots.add(unit);
      first = Math.min(first, unit);
      last = Math.max(last, unit);
    }
    if (last - first === spots.size - 1 && to.unit >= first && to.unit <= last + 1) return lines;
  }
  const placement = gather(lines, from);
  const { taken, words } = placement;
  const anchor = lines[to.line].units[to.unit];
  if (!words.length || (anchor && taken.has(anchor))) return lines;
  const crossLine = from.some(({ line, unit }) => line !== to.line && lines[line]?.units[unit]);
  const at = lines[to.line].units
    .slice(0, to.unit)
    .filter((unit) => !taken.has(unit)).length;
  // A new, empty line filled only from background lines is one too.
  const background =
    !lines[to.line].units.length &&
    from.every((each) => lines[each.line]?.background);
  return lines
    .map((line, index) => {
      let units = withoutPickedUnits(line.units, taken);
      if (index === to.line) {
        if (units[at]?.joined) words[0] = { ...words[0], joined: true };
        units = units.slice(0, at).concat(words, units.slice(at));
        recase(line.units, units, at, taken.has(line.units[0]), placement);
      } else {
        if (units === line.units) return line;
        if (taken.has(line.units[0])) inheritOpeningCase(line.units, units);
      }
      const changedLine = index === to.line ? crossLine : units.length < line.units.length;
      const next = changedLine ? dropEndComma(units) : units;
      if (index === to.line && background)
        return { ...line, units: next, background: true };
      return next.length === line.units.length &&
        next.every((unit, position) => unit === line.units[position])
        ? line
        : { ...line, units: next };
    })
    .filter((line) => line.units.length || line.part);
}

/** Moves the gap before `from.unit` to before `to.unit`, a syllable joint. */
export function moveSpace(
  lines: CreatorLine[],
  from: Cursor,
  to: Cursor,
): CreatorLine[] {
  const units = lines[from.line]?.units;
  if (
    !units ||
    from.line !== to.line ||
    from.unit === 0 ||
    units[from.unit]?.joined !== false ||
    !units[to.unit]?.joined
  )
    return lines;
  const result = lines.slice();
  const changed = units.slice();
  changed[from.unit] = { ...units[from.unit], joined: true };
  changed[to.unit] = { ...units[to.unit], joined: false };
  result[from.line] = { ...lines[from.line], units: changed };
  return result;
}

/** Index of the first trailing comma, or the length when there are none. */
export function trailingCommaStart(text: string) {
  let end = text.length;
  while (end && ",，、".includes(text[end - 1])) end--;
  return end;
}

/** Remove commas stranded at a line ending, including separate punctuation units. */
export function dropEndComma(units: CreatorUnit[]): CreatorUnit[] {
  for (let end = units.length; end; end--) {
    const last = units[end - 1];
    const cut = trailingCommaStart(last.text);
    if (cut === last.text.length) return end === units.length ? units : units.slice(0, end);
    if (cut) return [...units.slice(0, end - 1), { ...last, text: last.text.slice(0, cut) }];
  }
  return units;
}

export function breakLine(
  lines: CreatorLine[],
  at: Cursor,
  onlyThisWord: boolean,
  picked: Cursor[] = [],
): CreatorLine[] {
  const line = lines[at.line];
  if (!line?.units[at.unit]) return lines;
  const chosen =
    picked.length > 1 &&
    picked.some((each) => each.line === at.line && each.unit === at.unit);
  if (chosen && onlyThisWord) return picksToNewLine(lines, picked, at.line);
  if (chosen) {
    let first = at.unit;
    for (const each of picked) {
      if (each.line === at.line) first = Math.min(first, each.unit);
    }
    at = { line: at.line, unit: first };
  }
  const moved = onlyThisWord
    ? [line.units[at.unit]]
    : line.units.slice(at.unit);
  const stay = onlyThisWord
    ? line.units.filter((_, index) => index !== at.unit)
    : line.units.slice(0, at.unit);
  if (!stay.length) return lines;
  const capital = capitalised(line.units[0]);
  const fresh = (units: CreatorUnit[]) =>
    units.map((unit, index) =>
      index
        ? unit
        : capital
          ? cased({ ...unit, joined: false }, true)
          : { ...unit, joined: false },
    );
  return [
    ...lines.slice(0, at.line),
    { ...line, units: dropEndComma(fresh(stay)) },
    {
      units: dropEndComma(fresh(moved)),
      direction: line.direction,
      background: line.background,
      opposite: line.opposite,
    },
    ...lines.slice(at.line + 1),
  ];
}

function picksToNewLine(
  lines: CreatorLine[],
  picked: Cursor[],
  after: number,
): CreatorLine[] {
  const { taken, words, openings } = gather(lines, picked);
  if (!words.length) return lines;
  inheritOpeningCase(lines[after].units, words);
  lowerOpenings(words, 0, openings);
  const result: CreatorLine[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const units = withoutPickedUnits(line.units, taken);
    if (units === line.units) result.push(line);
    else if (units.length) {
      if (taken.has(line.units[0])) inheritOpeningCase(line.units, units);
      result.push({ ...line, units: units.length < line.units.length ? dropEndComma(units) : units });
    }
    if (index === after) result.push({
      units: dropEndComma(words),
      direction: line.direction,
      background: line.background,
      opposite: line.opposite,
    });
  }
  return result;
}
