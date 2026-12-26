import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { bareSongPart, normalizeSongPart, sectionLabel, songSection, type SongSection } from "./song-parts";
import { repeatedPieces, symbolPieces } from "./ttml-syllables";

/** "eigh-" runs straight on into the next word, with no space. */
export const runsOn = (text: string) => /[\p{L}\p{N}’']-$/u.test(text);

export function textOf(line: CreatorLine) {
  let text = "";
  for (let i = 0; i < line.units.length; i++) {
    const unit = line.units[i];
    if (i && !unit.joined) text += " ";
    text += unit.text;
  }
  return text;
}

export const textBody = (line: CreatorLine) => line.units
  .map((unit, index) => (index === 0 ? "" : unit.joined ? "|" : " ") + unit.text)
  .join("");

export const withoutSection = ({ part: _part, singer: _singer, ...line }: CreatorLine): CreatorLine => line;

export function textUnits(body: string, editing: boolean) {
  const units: CreatorUnit[] = [];
  for (const word of body.split(/\s+/)) {
    const start = units.length;
    let joined = !editing && start > 0 && runsOn(units[start - 1].text);
    for (const part of word.includes("|") ? word.split("|") : [word]) {
      if (!part) continue;
      // Editing keeps existing timing boundaries, even when a span
      // contains several characters that normally split apart.
      if (editing) {
        units.push({ text: part, joined });
        joined = true;
        continue;
      }
      for (const piece of symbolPieces(part)) {
        for (const text of repeatedPieces(piece)) {
          units.push({ text, joined });
          joined = true;
        }
      }
    }
  }
  return units;
}

export const OPPOSITE_PREFIX = "v2:";

/**
 * The Genius section a "[Chorus]" style line names, in any language Genius
 * writes them: "[Verse 2: Someone]" names a Verse, "[Refrão]" a Chorus.
 * Undefined for "[]" and names Genius doesn't use; such lines are still
 * never lyrics.
 */
export function sectionName(text: string): string | undefined {
  return sectionOf(text)?.part;
}
export function sectionOf(text: string): SongSection | undefined {
  const match = /^\[([^\]]*)\]$/.exec(text.trim());
  return match ? songSection(match[1]) : undefined;
}
export const sectionFrom = (line: CreatorLine): SongSection | undefined =>
  line.part
    ? { part: normalizeSongPart(line.part), ...(line.singer && { singer: line.singer }) }
    : undefined;
export const emptySection = (section: SongSection): CreatorLine =>
  ({ units: [], background: false, opposite: false, ...section });
export const isSectionLine = (text: string) => /^\[[^\]]*\]$/.test(text.trim());

/** Whether one pair of brackets holds the whole text: "(a) b (c)" is two. */
function enclosed(text: string) {
  if (!text.startsWith("(") || !text.endsWith(")")) return false;
  let depth = 0;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === "(") depth++;
    else if (text[at] === ")" && --depth === 0 && at < text.length - 1)
      return false;
  }
  return true;
}

/** Parse written lines before reconciling edits with existing timing. */
export function parseDraft(text: string, bareSections = false, editing = false): CreatorLine[] {
  const lines: CreatorLine[] = [];
  const rows = text.split(/\r?\n/);
  const lastContent = bareSections ? rows.findLastIndex((line) => !!line.trim()) : -1;
  let section: SongSection | undefined;
  for (const [index, raw] of rows.entries()) {
    const bracketed = isSectionLine(raw);
    const part = index < lastContent ? bareSongPart(raw) : undefined;
    if (bracketed || part) {
      if (section) lines.push(emptySection(section));
      section = part ? { part } : sectionOf(raw);
      continue;
    }
    let body = raw.trim();
    let opposite = false;
    if (body.toLowerCase().startsWith(OPPOSITE_PREFIX)) {
      opposite = true;
      body = body.slice(OPPOSITE_PREFIX.length).trim();
    }
    let background = false;
    if (body.length > 2 && enclosed(body)) {
      background = true;
      body = body.slice(1, -1).trim();
    }
    const units = textUnits(body, editing);
    if (units.length) {
      lines.push({ units, background, opposite, ...section });
      section = undefined;
    }
  }
  if (section) lines.push(emptySection(section));
  return lines;
}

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
