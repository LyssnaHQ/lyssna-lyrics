import { joinText } from "../lyssna/word-groups";
import { lyricDirection } from "../lyssna/text-direction";
import { lineTimingOnly } from "./line-timing";
import { collapseWhitespace } from "../whitespace";
import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { bareSongPart, normalizeSongPart, sectionLabel, songSection, type SongSection } from "./song-parts";
import { plainDraftWords, repeatedPieces, symbolPieces } from "./ttml-syllables";

/** "eigh-" runs straight on into the next word, with no space. */
export const runsOn = (text: string) => text.endsWith("-") && /[\p{L}\p{N}’']-$/u.test(text);

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

export const hasKana = (unit: CreatorUnit) => KANA.test(unit.text);

export function wordDirection(text: string) {
  return lyricDirection(text);
}

export function lineDirection(line?: CreatorLine): "ltr" | "rtl" {
  return line?.direction ?? lyricDirection(line ? joinText(line.units) : "");
}

/**
 * Joins every word that follows one left open with a hyphen, fixing drafts
 * and files written before such words ran on. The same lines come back
 * when nothing needed joining.
 */
export function joinHyphenated(
  lines: CreatorLine[],
  checked?: WeakSet<CreatorLine | CreatorLine[]>,
  previous?: CreatorLine[],
): CreatorLine[] {
  if (checked?.has(lines)) return lines;
  // Timing edits usually replace a single row. Compare by position only
  // when the entire previous draft went through this normalization.
  if (previous && !checked?.has(previous)) previous = undefined;
  let fixed = lines;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (previous?.[i] === line || checked?.has(line)) continue;
    let units = line.units;
    if (!lineTimingOnly(line)) {
      for (let at = 1; at < units.length; at++) {
        const unit = units[at];
        if (unit.joined || unit.explicitSpace || !runsOn(units[at - 1].text)) continue;
        if (units === line.units) units = units.slice();
        units[at] = { ...unit, joined: true };
      }
    }
    if (units !== line.units) {
      if (fixed === lines) fixed = lines.slice();
      fixed[i] = { ...line, units };
    }
    // Only the normalized result is reusable. Undo can bring back the original.
    checked?.add(fixed[i]);
  }
  checked?.add(fixed);
  return fixed;
}

function joinUnits(line: CreatorLine, markJoins: boolean) {
  let text = "";
  for (let i = 0; i < line.units.length; i++) {
    const unit = line.units[i];
    if (i && !unit.joined) text += " ";
    else if (i && markJoins) text += "|";
    text += unit.text;
  }
  return text;
}

export const textOf = (line: CreatorLine) => joinUnits(line, false);
export const textBody = (line: CreatorLine) => joinUnits(line, true);

export const withoutSection = ({ part: _part, singer: _singer, ...line }: CreatorLine): CreatorLine => line;

interface DraftCache {
  lines: Map<string, CreatorUnit[]>;
  splits: Map<string, string[]>;
}

export function textUnits(body: string, editing: boolean, cache?: DraftCache) {
  const plain = editing ? !body.includes("|") : plainDraftWords.test(body);
  const prior = !plain && cache?.lines.get(body);
  if (prior) return prior.map(({ text, joined }) => ({ text, joined }));

  const words = body.match(/\S+/g);
  if (!words) return [];
  if (plain) return words.map(text => ({ text, joined: false }));

  const units = splitDraftWords(words, editing, cache?.splits);
  cache?.lines.set(body, units);
  return units;
}

function splitDraftWords(words: string[], editing: boolean, splits?: Map<string, string[]>) {
  if (words.length === 1 && !/[|-]/.test(words[0])) {
    return symbolPieces(words[0], splits).map((text, i) => ({ text, joined: i > 0 }));
  }

  const units: CreatorUnit[] = [];
  for (const word of words) {
    let joined = !editing && units.length > 0 && runsOn(units[units.length - 1].text);
    for (const part of word.includes("|") ? word.split("|") : [word]) {
      if (!part) continue;
      // Editing keeps explicit boundaries even for multi-character spans.
      if (editing) {
        units.push({ text: part, joined });
        joined = true;
        continue;
      }
      for (const piece of symbolPieces(part, splits)) {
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
const hasOppositePrefix = (text: string) => text.slice(0, OPPOSITE_PREFIX.length).toLowerCase() === OPPOSITE_PREFIX;

/** Move Genius backing vocals to separate lines after their lead. */
export function geniusBackgrounds(text: string): string {
  if (!text.includes("(")) return text.replaceAll("\r\n", "\n");
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const opening = raw.indexOf("(");
    if (opening < 0) {
      lines.push(raw);
      continue;
    }
    // Slice only at outer parentheses so nested groups keep their punctuation.
    const groups: string[] = [];
    let main = "";
    let depth = 0;
    let from = 0;
    for (let i = opening; i < raw.length; i++) {
      if (raw[i] === "(") {
        if (depth++ > 0) continue;
        main += raw.slice(from, i) + " ";
        from = i + 1;
      } else if (raw[i] === ")" && depth && --depth === 0) {
        groups.push(raw.slice(from, i));
        from = i + 1;
      }
    }
    if (depth) {
      lines.push(raw);
      continue;
    }
    const prefix = hasOppositePrefix(raw.trimStart()) ? OPPOSITE_PREFIX + " " : "";
    main = collapseWhitespace(main + raw.slice(from)).replace(/ (?=[,.!?])/g, "");
    if (prefix) main = main.slice(OPPOSITE_PREFIX.length).trimStart();
    if (main) lines.push(prefix + main);
    for (const group of groups) {
      for (const part of group.split(";")) {
        const trimmed = part.trim();
        if (trimmed) lines.push(prefix + "(" + trimmed + ")");
      }
    }
  }
  return lines.join("\n");
}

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
  // Only reuse complex splits within this import. Repeated lines need
  // distinct units so editing a timestamp never changes another verse.
  const cache: DraftCache | undefined = editing || rows.length < 2
    ? undefined : { lines: new Map(), splits: new Map() };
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
    const opposite = hasOppositePrefix(body);
    if (opposite) body = body.slice(OPPOSITE_PREFIX.length).trim();
    let background = false;
    if (body.length > 2 && enclosed(body)) {
      background = true;
      body = body.slice(1, -1).trim();
    }
    const units = textUnits(body, editing, cache);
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
