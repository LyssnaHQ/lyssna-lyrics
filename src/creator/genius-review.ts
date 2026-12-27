import type { CreatorLine, MissingLine } from "./ttml-creator-model";
import { textOf } from "./creator-text";
import { trailingCommaStart } from "./word-placement";

/** Which half of Genius's help a draft took: sections and who sings
 *  them, or the lyrics' brackets, capitals and missing lines. */
export type GeniusKind = "sections" | "lyrics";

export interface GeniusChanges {
  kind: GeniusKind;
  sections: { line: number; part: string }[];
  /** Lines that became background vocals. */
  backgrounds: { line: number; text: string }[];
  /** Lines each voice other than a section's first sings. */
  singers: { voice: string; lines: number[] }[];
  /** Lines with words another voice sings. */
  mixed: number[];
  /** Background lines Genius sings as lead. */
  leads: { line: number; text: string }[];
  /** Lead lines Genius has all in brackets. */
  echoes: { line: number; text: string }[];
  /** What Genius sings that the draft leaves out. */
  missing: MissingLine[];
  /** Lines that lost a comma left at their end. */
  commas: number[];
  /** Draft lines missing some of what Genius has there. */
  differs: { line: number; text: string; genius: string; fixable: boolean }[];
  /** Sections, backing vocals and singers the draft already had. */
  earlier: { line: number; label: string }[];
}

// A repeated chorus counts once per copy in the original draft.
class Occurrences {
  #counts = new Map<string, number>();

  add(key: string) {
    this.#counts.set(key, (this.#counts.get(key) ?? 0) + 1);
  }

  take(key: string) {
    const count = this.#counts.get(key);
    if (!count) return false;
    this.#counts.set(key, count - 1);
    return true;
  }
}

export function reviewLyrics(before: CreatorLine[], after: CreatorLine[], changes: GeniusChanges) {
  const backgrounds = new Occurrences();
  let trimmed: Occurrences | undefined;
  for (const line of before) {
    // An empty joined unit can leave a comma from the preceding unit at the end.
    const last = line.units[line.units.length - 1]?.text;
    if (!line.background && last && trailingCommaStart(last) === last.length) continue;
    const text = textOf(line);
    if (line.background) backgrounds.add(text);
    const end = trailingCommaStart(text);
    if (end < text.length) (trimmed ??= new Occurrences()).add(text.slice(0, end));
  }
  after.forEach((line, index) => {
    if (!line.background && !trimmed) return;
    const text = textOf(line);
    if (line.background) {
      if (backgrounds.take(text)) changes.earlier.push({ line: index, label: `(${text})` });
      else changes.backgrounds.push({ line: index, text });
    }
    if (trimmed?.take(text)) changes.commas.push(index);
  });
}

function mixedKey(line: CreatorLine) {
  if (!line.units.some(unit => unit.sungBy)) return;
  return line.units.map(unit => `${unit.text}\u0000${unit.sungBy ?? ""}`).join("\u0001");
}

const labelKey = (line: CreatorLine, label: string) => `${textOf(line)}\u0000${label}`;

export function reviewSections(before: CreatorLine[], after: CreatorLine[], changes: GeniusChanges) {
  const sections = new Occurrences();
  const singers = new Occurrences();
  const mixed = new Occurrences();
  for (const line of before) {
    if (line.part) sections.add(labelKey(line, line.part));
    if (line.sungBy) singers.add(labelKey(line, line.sungBy));
    const key = mixedKey(line);
    if (key !== undefined) mixed.add(key);
  }

  const groups = new Map<string, number[]>();
  const earlier = (line: number, label: string) => changes.earlier.push({ line, label });
  after.forEach((line, index) => {
    const { part, sungBy } = line;
    if (part) {
      if (sections.take(labelKey(line, part))) earlier(index, part);
      else changes.sections.push({ line: index, part });
    }
    if (sungBy) {
      if (singers.take(labelKey(line, sungBy))) earlier(index, `Sung by ${sungBy}`);
      else {
        let lines = groups.get(sungBy);
        if (!lines) {
          lines = [];
          groups.set(sungBy, lines);
          changes.singers.push({ voice: sungBy, lines });
        }
        lines.push(index);
      }
    }
    const key = mixedKey(line);
    if (key !== undefined) {
      if (mixed.take(key)) earlier(index, "Words sung by another voice");
      else changes.mixed.push(index);
    }
  });
}
