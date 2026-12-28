import { emptySection, sectionFrom, withoutSection } from "./creator-text";
import { artistNames, normalizeSongPart, sectionEnd, sectionStart, singerList, voicesOf } from "./song-parts";
import type { CreatorLine } from "./ttml-creator-model";

/** Move the heading to the boundary before a lyric line without moving any lyrics. */
export function moveSectionHeading(lines: CreatorLine[], from: number, before: number) {
  const source = lines[from];
  const section = source && sectionFrom(source);
  if (!section || from === before || before < 0 || before > lines.length) return;
  const target = lines[before];
  const insert = !target || !!target.part;
  const remove = !source.units.length;
  const positions: number[] = [];
  const moved: CreatorLine[] = [];
  for (const [index, line] of lines.entries()) {
    if (insert && index === before) moved.push(emptySection(section));
    if (remove && index === from) {
      positions.push(-1);
      continue;
    }
    positions.push(moved.length);
    moved.push(index === from ? withoutSection(line) : index === before && !insert
      ? { ...withoutSection(line), ...section } : line);
  }
  if (before === lines.length) moved.push(emptySection(section));
  const headingIndex = before - (remove && from < before ? 1 : 0);
  return { lines: moved, positions, headingIndex };
}

function registerSinger(voices: string[], name: string) {
  const existing = voices.find(voice => voice.toLowerCase() === name.toLowerCase());
  if (existing) return existing;
  voices.push(name);
  return name;
}

/** `before` refers to the original list. Only headings in `sections` travel with the selection. */
export function moveLines(lines: CreatorLine[], selected: ReadonlySet<number>, before: number,
  joinSection: boolean, sections: ReadonlySet<number>) {
  const moving: number[] = [];
  const remaining: number[] = [];
  const sourceSections: number[] = [];
  let source = -1;
  let start = 0;
  lines.forEach((line, index) => {
    if (line.part) source = index;
    sourceSections.push(source);
    if (selected.has(index)) moving.push(index);
    else {
      if (index < before) start++;
      remaining.push(index);
    }
  });
  if (!moving.length) return;

  const target = joinSection ? lines[before] : undefined;
  if (joinSection && (!target?.part || sections.size)) return;
  const destination = joinSection ? before : sectionStart(lines, before - 1);
  // Track heading identity even when a different line becomes its first lyric.
  const headings = new Map<number, number>();
  for (const index of moving) {
    if (!lines[index].part || sections.has(index)) continue;
    headings.set(index, -1);
    // A partial move leaves the heading on the next line in its original section.
    if (joinSection && index === before) continue;
    const end = sectionEnd(lines, index);
    let next = index + 1;
    while (next < end && selected.has(next)) next++;
    if (destination === index && before <= next && !sections.has(moving[0])) {
      headings.set(moving[0], index);
    } else if (next < end) headings.set(next, index);
  }
  if (target?.part) {
    headings.set(before, -1);
    headings.set(moving[0], before);
  }

  const order = [...remaining.slice(0, start), ...moving, ...remaining.slice(start)];
  const secondSinger = target?.singer ? voicesOf(target.singer)[1] : undefined;
  let section = -1;
  let headingAt = -1;
  let voices: string[] = [];
  const next: CreatorLine[] = [];
  for (const index of order) {
    const line = lines[index];
    const heading = headings.get(index) ?? index;
    const { part, singer } = lines[heading] ?? {};
    if (part) {
      section = heading;
      headingAt = next.length;
      voices = voicesOf(singer ?? "");
    }
    const at = next.length;
    next.push(part === line.part && singer === line.singer ? line : { ...line, part, singer });
    const origin = sourceSections[index];
    if (!selected.has(index) || origin === section) continue;

    // Resolve an inherited lead before the line starts using its new section.
    // Unsectioned v2 lines only have a duet side until they join a named duet.
    let sungBy = line.sungBy;
    if (!sungBy && line.units.length) {
      sungBy = origin >= 0 ? voicesOf(lines[origin].singer ?? "")[0]
        : line.opposite ? secondSinger : undefined;
    }
    const count = voices.length;
    if (sungBy && headingAt >= 0) sungBy = registerSinger(voices, sungBy);
    if (sungBy !== line.sungBy) next[at] = { ...next[at], sungBy };
    if (headingAt < 0) continue;
    if (line.units.some(unit => unit.sungBy)) {
      const units = line.units.map(unit => {
        if (!unit.sungBy) return unit;
        const voice = registerSinger(voices, unit.sungBy);
        return voice === unit.sungBy ? unit : { ...unit, sungBy: voice };
      });
      next[at] = { ...next[at], units };
    }
    if (voices.length !== count) {
      next[headingAt] = { ...next[headingAt], singer: singerList(voices) };
    }
  }
  if (next.every((line, index) => line === lines[index])) return;
  return { lines: next, order, start, count: moving.length };
}

export function setLineText(
  lines: CreatorLine[],
  index: number,
  key: "translation" | "romanization",
  value: string,
): CreatorLine[] {
  const line = lines[index];
  return line ? lines.with(index, { ...line, [key]: value || undefined }) : lines.slice();
}

/**
 * Names the section starting at a line, or starts one there that keeps the
 * singers of the section it splits off from. No name removes the section,
 * so its lines join the one above.
 */
export function setSection(
  lines: CreatorLine[],
  index: number,
  part?: string,
): CreatorLine[] {
  const line = lines[index];
  if (!line) return lines;
  const name = part && normalizeSongPart(part.trim());
  if (!name) {
    if (!line.part) return lines;
    const { part: _part, singer: _singer, ...rest } = line;
    return lines.with(index, rest);
  }
  const from = sectionStart(lines, index);
  const singer = line.part ? line.singer : lines[from]?.singer;
  return lines.with(index, { ...line, part: name, ...(singer ? { singer } : {}) });
}

/** Keep implicit lead vocals and explicit word overrides attached to their boxes. */
export function setSectionSinger(
  lines: CreatorLine[],
  index: number,
  entries: readonly { original?: string; name: string }[],
): CreatorLine[] {
  const line = lines[index];
  if (!line?.part) return lines;
  const previous = voicesOf(line.singer ?? "");
  const renamed = new Map<string, string>();
  const names: string[] = [];
  for (const entry of entries) {
    const name = artistNames(entry.name).join(" & ");
    if (!name) continue;
    if (entry.original) renamed.set(entry.original, name);
    if (!names.includes(name)) names.push(name);
  }
  if (names.length === previous.length && previous.every((name, i) => name === names[i] && renamed.get(name) === name))
    return lines;
  const singer = singerList(names) || undefined;
  const resolve = (name: string) => renamed.get(name) ?? (names.includes(name) ? name : undefined);
  const next = lines.slice();
  const end = sectionEnd(lines, index);
  for (let at = index; at < end; at++) {
    const current = lines[at];
    const voice = resolve(current.sungBy ?? previous[0]) ?? names[0];
    const sungBy = voice === names[0] ? undefined : voice;
    const units = current.units.map(unit => {
      if (!unit.sungBy) return unit;
      const own = resolve(unit.sungBy);
      return { ...unit, sungBy: own === voice ? undefined : own };
    });
    next[at] = { ...current, ...(at === index && { singer }), sungBy, units };
  }
  return next;
}
