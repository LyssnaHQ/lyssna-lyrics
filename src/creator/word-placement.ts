import type { CreatorLine, CreatorUnit, Cursor } from "./ttml-creator-model";
import { selectedUnitsByLine } from "./creator-selection";

export function wordBounds(units: CreatorUnit[], index: number) {
  let start = index;
  while (start > 0 && units[start].joined) start--;
  let end = index + 1;
  while (end < units.length && units[end].joined) end++;
  return { start, end };
}

export function toggleJoin(lines: CreatorLine[], at: Cursor): CreatorLine[] {
  if (at.unit === 0) return lines;
  return lines.map((line, index) =>
    index === at.line
      ? {
          ...line,
          units: line.units.map((unit, position) =>
            position === at.unit ? { ...unit, joined: !unit.joined } : unit,
          ),
        }
      : line,
  );
}

/** Removes the Space blocks before each `unit`; past the last word, the
 * trailing space. */
export function removeSpaces(
  lines: CreatorLine[],
  gaps: Cursor[],
): CreatorLine[] {
  const selected = selectedUnitsByLine(gaps);
  return lines.map((line, index): CreatorLine => {
    const here = selected.get(index);
    if (!here) return line;
    const { spaceAfter, ...rest } = line;
    const next: CreatorLine = {
      ...rest,
      units: line.units.map((unit, position) =>
        position && here.has(position)
          ? { ...unit, joined: true }
          : unit,
      ),
    };
    if (spaceAfter && !here.has(line.units.length))
      next.spaceAfter = true;
    return next;
  });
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
  !!unit && /^\P{L}*\p{Lu}/u.test(unit.text);

function cased(unit: CreatorUnit, upper: boolean): CreatorUnit {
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

/**
 * Keeps sentence case after `moved` words land at `at` in `units`, a line
 * that was `before`. Lines written in lower case stay that way.
 */
function recase(
  before: CreatorUnit[],
  units: CreatorUnit[],
  at: number,
  moved: { unit: CreatorUnit; first: boolean; capital: boolean }[],
) {
  const lost = moved.some((each) => each.unit === before[0]);
  if (at === 0 && moved.length && !before.length) {
    if (moved[0].capital) units[0] = cased(units[0], true);
  } else if (at === 0 && moved.length) {
    const displaced = units[moved.length];
    if (!lost && capitalised(displaced)) {
      units[0] = cased(units[0], true);
      units[moved.length] = cased(displaced, false);
    }
  } else if (lost) inheritOpeningCase(before, units);
  if (at >= 0)
    moved.forEach((each, index) => {
      const spot = at + index;
      if (spot > 0 && each.first && units[spot])
        units[spot] = cased(units[spot], false);
    });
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
  const word = source.units
    .slice(start, end)
    .map((unit, index) => (index ? unit : { ...unit, joined: false }));
  const kept = source.units.filter((_, index) => index < start || index >= end);
  if (kept[0]) kept[0] = { ...kept[0], joined: false };
  const into = same ? kept : target.units;
  const at = same && to.unit > start ? to.unit - word.length : to.unit;
  // Dropped between two syllables, it becomes a syllable of that word.
  if (into[at]?.joined) word[0] = { ...word[0], joined: true };
  const placed = [...into.slice(0, at), ...word, ...into.slice(at)];
  const moved = source.units.slice(start, end).map((unit, index) => ({
    unit,
    first: start === 0 && index === 0,
    capital: capitalised(source.units[0]),
  }));
  if (!same) recase(source.units, kept, -1, moved);
  recase(same ? source.units : target.units, placed, at, moved);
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

function gather(lines: CreatorLine[], from: Cursor[]) {
  const taken = new Set<CreatorUnit>();
  const words: CreatorUnit[] = [];
  const moved: { unit: CreatorUnit; first: boolean; capital: boolean }[] = [];
  let previous: Cursor | null = null;
  for (const at of [...from].sort(
    (a, b) => a.line - b.line || a.unit - b.unit,
  )) {
    const unit = lines[at.line]?.units[at.unit];
    if (!unit || taken.has(unit)) continue;
    // Syllables picked side by side stay one word; anything else moves as
    // its own word.
    const follows = previous?.line === at.line && previous.unit === at.unit - 1;
    taken.add(unit);
    words.push(follows ? unit : { ...unit, joined: false });
    moved.push({
      unit,
      first: at.unit === 0,
      capital: capitalised(lines[at.line].units[0]),
    });
    previous = at;
  }
  return { taken, words, moved };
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
  const { taken, words, moved } = gather(lines, from);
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
        if (units === line.units) units = units.slice();
        if (units[at]?.joined) words[0] = { ...words[0], joined: true };
        units.splice(at, 0, ...words);
        recase(line.units, units, at, moved);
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
  return lines.map((line, index) =>
    index === from.line
      ? {
          ...line,
          units: units.map((unit, position) =>
            position === from.unit
              ? { ...unit, joined: true }
              : position === to.unit
                ? { ...unit, joined: false }
                : unit,
          ),
        }
      : line,
  );
}

/** Remove commas stranded at a line ending, including separate punctuation units. */
export function dropEndComma(units: CreatorUnit[]): CreatorUnit[] {
  let end = units.length;
  while (end > 0 && /^[,，、]+$/u.test(units[end - 1].text)) end--;
  if (!end) return units;
  const last = units[end - 1];
  const text = last.text.replace(/[,，、]+$/u, "");
  if (text !== last.text) return [...units.slice(0, end - 1), { ...last, text }];
  return end === units.length ? units : units.slice(0, end);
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
  if (chosen)
    at = {
      line: at.line,
      unit: Math.min(
        ...picked
          .filter((each) => each.line === at.line)
          .map((each) => each.unit),
      ),
    };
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
  const { taken, words, moved } = gather(lines, picked);
  if (!words.length) return lines;
  const fresh: CreatorUnit[] = words.map((unit, index) =>
    index === 0
      ? capitalised(lines[after].units[0])
        ? cased(unit, true)
        : unit
      : moved[index].first
        ? cased(unit, false)
        : unit,
  );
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
      units: dropEndComma(fresh),
      direction: line.direction,
      background: line.background,
      opposite: line.opposite,
    });
  }
  return result;
}
