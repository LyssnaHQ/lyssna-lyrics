import type { CreatorLine, Cursor } from "./ttml-creator-model";

// Selection state is replaced, never mutated. Reuse empty values so
// clicks on an already clear editor retain the row and waveform indexes.
export const noLines: ReadonlySet<number> = new Set();
export const noWords: Cursor[] = [];
Object.freeze(noWords);

export function pickLines(previous: ReadonlySet<number>, anchor: number, index: number, range: boolean) {
  if (range) {
    const end = Math.max(anchor, index);
    let at = Math.min(anchor, index);
    while (at <= end && previous.has(at)) at++;
    if (at > end) return previous;
    const next = new Set(previous);
    for (; at <= end; at++) next.add(at);
    return next;
  }
  const next = new Set(previous);
  if (!next.delete(index)) next.add(index);
  return next.size ? next : noLines;
}

export function toggleWord(selection: Cursor[], at: Cursor, selected: boolean) {
  if (!selected) return [...selection, at];
  if (selection.length === 1) return noWords;
  return selection.filter(each => each.line !== at.line || each.unit !== at.unit);
}

export function lineRange(start: number, end: number) {
  const picked = new Set<number>();
  for (let line = start; line < end; line++) picked.add(line);
  return picked.size ? picked : noLines;
}

export interface BarSpan {
  start: number;
  end: number;
}

// Retain the drawn ranges across text edits and changes to unselected
// lines. The waveform canvas only depends on the ordered timestamps.
export function createBarSpans() {
  let previous: BarSpan[] = [];
  let selection: ReadonlySet<number> | undefined;
  let indexes: number[] = [];
  return (spans: (BarSpan | null)[], picked: ReadonlySet<number>, extra: number | undefined, offset: number) => {
    if (selection !== picked) {
      selection = picked;
      indexes = [...picked].sort((a, b) => a - b);
    }
    let next: BarSpan[] | undefined;
    let count = 0;
    // Merge the cursor into the drawing order without sorting again.
    let i = 0;
    while (i < indexes.length || extra !== undefined) {
      let index: number;
      if (extra !== undefined && (i === indexes.length || extra < indexes[i])) {
        index = extra;
        extra = undefined;
      } else index = indexes[i++];
      const span = spans[index];
      if (!span) continue;
      const start = span.start - offset;
      const end = span.end - offset;
      const shown = previous[count];
      if (next || shown?.start !== start || shown.end !== end) {
        next ??= previous.slice(0, count);
        next.push(offset === 0 ? span : { start, end });
      }
      count++;
    }
    if (next) previous = next;
    else if (count < previous.length) previous = previous.slice(0, count);
    return previous;
  };
}

export function selectedLineIndexes(lines: CreatorLine[], picked: ReadonlySet<number>, active: number) {
  const indexes = [...picked].filter((index) => lines[index]).sort((a, b) => a - b);
  return indexes.length ? indexes : lines[active] ? [active] : [];
}

// A selection covers syllables, regardless of which reading part is active.
// Keep the ordered arrays for edits and index them once for row rendering.
export function selectedUnitsByLine(selection: readonly Cursor[]) {
  const byLine = new Map<number, Set<number>>();
  for (const { line, unit } of selection) {
    let units = byLine.get(line);
    if (!units) {
      units = new Set();
      byLine.set(line, units);
    }
    units.add(unit);
  }
  return byLine;
}

function fitsWordMask(unit: number) {
  return unit >= 0 && unit < 32 && Number.isInteger(unit);
}

export function indexSelection(selection: readonly Cursor[]) {
  if (!selection.length) return () => false;
  // Most selections span consecutive lines with at most 32 units each.
  // Keep a single bit per unit, with a set fallback for wider or sparse ranges.
  const first = selection[0].line;
  const last = selection[selection.length - 1].line;
  const count = last - first + 1;
  const masks = new Uint32Array(count > 0 && count <= selection.length ? count : 0);
  for (const { line, unit } of selection) {
    const row = line - first;
    if (row < 0 || row >= masks.length || !Number.isInteger(row) || !fitsWordMask(unit)) {
      const byLine = selectedUnitsByLine(selection);
      return ({ line, unit }: Cursor) => byLine.get(line)?.has(unit) ?? false;
    }
    masks[row] |= 1 << unit;
  }
  return ({ line, unit }: Cursor) =>
    line >= first && line <= last && fitsWordMask(unit) && !!(masks[line - first] & (1 << unit));
}

// The timeline checks whether to open the menu, then the menu reads
// the same gaps on each render. Collect them only on the first request.
export function createGapLookup(lines: CreatorLine[], group: Cursor[], inGroup: (at: Cursor) => boolean) {
  let gaps: Cursor[] | undefined;
  return (at: Cursor) => {
    if (group.length < 2 || !inGroup(at)) return noWords;
    return gaps ??= group.filter(({ line, unit }) => unit > 0 && lines[line]?.units[unit]?.joined === false &&
      inGroup({ line, unit: unit - 1 }));
  };
}

export function selectRange(lines: CreatorLine[], from: Cursor, to: Cursor) {
  const forward = from.line < to.line || (from.line === to.line && from.unit <= to.unit);
  const first = forward ? from : to;
  const last = forward ? to : from;
  const words: Cursor[] = [];
  const spaces: Cursor[] = [];
  for (let line = first.line; line <= last.line; line++) {
    const units = lines[line]?.units;
    if (!units) continue;
    const start = line === first.line ? Math.max(0, first.unit) : 0;
    const end = line === last.line ? Math.min(units.length, last.unit + 1) : units.length;
    for (let unit = start; unit < end; unit++) {
      const at = { line, unit };
      // A gap belongs to the following syllable. Leave the leading gap out.
      if (words.length && unit > 0 && !units[unit].joined) spaces.push(at);
      words.push(at);
    }
  }
  return { words: words.length ? words : noWords, spaces: spaces.length ? spaces : noWords };
}

function mapPickedLines(
  lines: CreatorLine[],
  picked: ReadonlySet<number>,
  edit: (line: CreatorLine) => CreatorLine,
) {
  const next = lines.slice();
  for (const index of picked) {
    const line = lines[index];
    if (line) next[index] = edit(line);
  }
  return next;
}

export function toggleLine(
  lines: CreatorLine[],
  index: number,
  key: "background" | "opposite",
): CreatorLine[] {
  const line = lines[index];
  return line ? lines.with(index, { ...line, [key]: !line[key] }) : lines.slice();
}

export function setLineFlag(
  lines: CreatorLine[],
  picked: ReadonlySet<number>,
  key: "background" | "opposite",
  on: boolean,
): CreatorLine[] {
  return mapPickedLines(lines, picked, line => ({ ...line, [key]: on }));
}

export function shiftLines(
  lines: CreatorLine[],
  picked: ReadonlySet<number>,
  ms: number,
): CreatorLine[] {
  const move = (time: number) => Math.max(0, time + ms);
  return mapPickedLines(lines, picked, line => ({
    ...line,
    ...(line.lineTiming && {
      lineTiming: { start: move(line.lineTiming.start), end: line.lineTiming.end === undefined ? undefined : move(line.lineTiming.end) },
    }),
    units: line.units.map((unit) => ({
      ...unit,
      start: unit.start === undefined ? undefined : move(unit.start),
      end: unit.end === undefined ? undefined : move(unit.end),
      ...(unit.romanStarts && { romanStarts: unit.romanStarts.map(at => at === null ? null : move(at)) }),
    })),
  }));
}

export function clearLines(
  lines: CreatorLine[],
  picked: ReadonlySet<number>,
): CreatorLine[] {
  return mapPickedLines(lines, picked, line => ({
    ...line,
    lineTiming: undefined,
    units: line.units.map((unit) => ({
      ...unit,
      start: undefined,
      end: undefined,
    })),
  }));
}
