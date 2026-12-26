import { vocalEnd, wordGroups, type AnimatedWord } from "./lyric-motion";
import { GRAVITY, gravityPieces, hash, speedMultiplier, wordWindow } from "./space-gravity";
import type { Lyrics } from "./types";

export const LINK_LEAD_MS = 28;
export const MAX_LINK_TRAVEL_MS = 680;

export interface Entity {
  order: number;
  key: string;
  text: string;
  /** Source line index, and the syllables to animate like normal lyrics. */
  line: number;
  words: AnimatedWord[];
  nextWordStart?: number;
  previous?: Entity;
  phraseStart: number;
  phraseEnd: number;
  start: number;
  end: number;
  /** Lead line ordinal this word belongs to (backing vocals use their parent). */
  lead: number;
  /** Position within its line, for the spawn layout. */
  slot: number;
  slots: number;
  phraseOffset: number;
  /** Index across all lead words, or -1 for backing vocals. */
  index: number;
  background: boolean;
  opposite: boolean;
  seed: number;
  speed: number;
}
interface LeadLine {
  start: number;
  end: number;
  words: Entity[];
}

/** Splits lyrics into floating word entities grouped by lead line. */
export function prepareGravity(lyrics: Lyrics) {
  const entities: Entity[] = [];
  const leads: LeadLine[] = [];
  let previousLead: Entity | undefined;
  const leadWords: Entity[] = [];
  const byKey = new Map<string, Entity>();
  const boundaries = new Set<number>();
  let finalEnd = -Infinity;
  for (const [lineIndex, line] of lyrics.lines.entries()) {
    if (!line.words.length) continue;
    if (!line.background || !leads.length)
      leads.push({
        start: line.start_ms,
        end: line.end_ms,
        words: [],
      });
    const lead = leads.length - 1;
    // Visibility changes at phrase edges, including the early entrances
    // for the current line fade and the link to the next backing vocal.
    boundaries.add(line.start_ms);
    boundaries.add(line.end_ms);
    boundaries.add(vocalEnd(line));
    boundaries.add(line.start_ms - GRAVITY.presenceFadeMs);
    if (line.background) boundaries.add(line.start_ms - MAX_LINK_TRAVEL_MS - LINK_LEAD_MS);
    const pieces = wordGroups(line.words).flatMap(gravityPieces).filter((piece) => piece.text);
    const speed = speedMultiplier(line.words.map((word) => word.start_ms));
    let previousInPhrase: Entity | undefined;
    let phraseOffset = 0;
    for (const [slot, piece] of pieces.entries()) {
      const { text } = piece;
      const background = line.background;
      // A trailing space inside a rotated word's paint box draws a dotted
      // hairline past its last letter; floating words need no spacing.
      const words = piece.words.map((word, index, all) =>
        index === all.length - 1
          ? { ...word, text: word.text.trimEnd() }
          : word,
      );
      const entity: Entity = {
        order: entities.length,
        key: `${lineIndex}:${slot}`,
        text,
        line: lineIndex,
        words,
        nextWordStart: pieces[slot + 1]?.start,
        previous: background ? previousInPhrase : previousLead,
        phraseStart: line.start_ms,
        phraseEnd: line.end_ms,
        start: piece.start,
        end: piece.end,
        lead,
        slot,
        slots: pieces.length,
        phraseOffset,
        index: background ? -1 : leadWords.length,
        background,
        opposite: line.opposite,
        seed: hash(`${line.start_ms}:${line.end_ms}:${text}:${slot}`),
        speed,
      };
      entities.push(entity);
      byKey.set(entity.key, entity);
      phraseOffset += Array.from(text).length + 1;
      previousInPhrase = entity;
      if (!background) {
        previousLead = entity;
        leadWords.push(entity);
        leads[lead].words.push(entity);
        boundaries.add(entity.start);
        boundaries.add(entity.end);
        finalEnd = Math.max(finalEnd, entity.end);
      }
    }
  }
  return { entities, leads, leadWords, byKey, finalEnd, boundaries: [...boundaries].sort((a, b) => a - b) };
}

export type Role = "current" | "next" | "previous";
export function gravityRole(
  entity: Entity,
  lead: LeadLine,
  time: number,
  finalEnd: number,
): Role {
  if (entity.background)
    return time < entity.start
      ? "next"
      : time < entity.end
        ? "current"
        : "previous";
  if (time >= finalEnd) return "previous";
  if (time >= lead.start && time < lead.end) return "current";
  return time < lead.start ? "next" : "previous";
}

/** Lead line and word the window centres on: the one sung or coming next. */
export function gravityAnchor(
  prepared: ReturnType<typeof prepareGravity>,
  time: number,
) {
  const { leads } = prepared;
  if (!leads.length) return { line: -1, word: Number.NaN };
  let line = leads.findIndex((lead) => time < lead.end);
  if (line < 0) line = leads.length - 1;
  const words = leads[line].words;
  const word =
    words.find((entity) => time >= entity.start && time < entity.end) ??
    words.find((entity) => time < entity.start) ??
    words.at(-1);
  return { line, word: word?.index ?? Number.NaN };
}

/** Words to show: a window around the sung word plus its line and backing. */
export function visibleGravity(
  prepared: ReturnType<typeof prepareGravity>,
  time: number,
  count: number,
  currentLineOnly: boolean,
  anchor: ReturnType<typeof gravityAnchor>,
) {
  if (currentLineOnly) {
    // Keep simultaneous lead vocals and let longer backing phrases finish.
    return prepared.entities.filter(entity => {
      const lead = prepared.leads[entity.lead];
      return (lead.start - GRAVITY.presenceFadeMs <= time && time < lead.end) ||
        (entity.background && entity.phraseStart <= time && time < entity.phraseEnd);
    });
  }
  const range = wordWindow(anchor.word, prepared.leadWords.length, count);
  const lines = new Set<number>();
  if (anchor.line >= 0) lines.add(anchor.line);
  if (range) {
    for (let i = range.first; i <= range.last; i++) lines.add(prepared.leadWords[i].lead);
  }
  return prepared.entities.filter(
    (entity) =>
      (entity.background &&
        (lines.has(entity.lead) ||
          (entity.phraseStart - MAX_LINK_TRAVEL_MS - LINK_LEAD_MS <= time && time < entity.phraseEnd))) ||
      entity.lead === anchor.line ||
      (!!range && entity.index >= range.first && entity.index <= range.last),
  );
}
