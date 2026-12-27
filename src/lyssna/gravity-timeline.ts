import { upperBound } from "../timeline";
import { vocalEnd, type AnimatedWord } from "./lyric-motion";
import { wordGroups } from "./word-groups";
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
  firstPhrase: number;
  start: number;
  end: number;
  words: Entity[];
}

/** Splits lyrics into floating word entities grouped by lead line. */
export function prepareGravity(lyrics: Lyrics) {
  const phrases: Entity[][] = [];
  const leadEnds: number[] = [];
  const earliestStarts: number[] = [];
  const latestEnds: number[] = [];
  const leads: LeadLine[] = [];
  let previousLead: Entity | undefined;
  const leadWords: Entity[] = [];
  const byKey = new Map<string, Entity>();
  const boundaries = new Set<number>([0]);
  let finalEnd = -Infinity;
  for (const [lineIndex, line] of lyrics.lines.entries()) {
    // Annotations may have line timing without any floating words.
    boundaries.add(line.start_ms);
    boundaries.add(vocalEnd(line));
    for (const annotation of [line.reading, line.translatedLine]) {
      if (annotation) for (const word of annotation.words) boundaries.add(word.start_ms);
    }
    if (!line.words.length) continue;
    const phrase: Entity[] = [];
    phrases.push(phrase);
    if (!line.background || !leads.length) {
      // Preserve display order even when a duet's second line finishes first.
      leadEnds.push(Math.max(leadEnds.at(-1) ?? -Infinity, line.end_ms));
      leads.push({
        firstPhrase: phrases.length - 1,
        start: line.start_ms,
        end: line.end_ms,
        words: [],
      });
    }
    const lead = leads.length - 1;
    // Visibility changes at phrase edges, including the early entrances
    // for the current line fade and the link to the next backing vocal.
    boundaries.add(line.end_ms);
    const fadeStart = line.start_ms - GRAVITY.presenceFadeMs;
    const linkStart = line.start_ms - MAX_LINK_TRAVEL_MS - LINK_LEAD_MS;
    boundaries.add(fadeStart);
    if (line.background) boundaries.add(linkStart);

    // A backing phrase can appear both with its lead and independently.
    // Include both intervals, even if their timings are out of order.
    const leadStart = leads[lead].start - GRAVITY.presenceFadeMs;
    const earliest = line.background ? Math.min(leadStart, linkStart) : leadStart;
    earliestStarts.push(Number.isNaN(earliest) ? -Infinity : earliest);
    latestEnds.push(Math.max(latestEnds.at(-1) ?? -Infinity, line.end_ms));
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
        order: byKey.size,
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
      phrase.push(entity);
      byKey.set(entity.key, entity);
      phraseOffset += Array.from(text).length + 1;
      previousInPhrase = entity;
      boundaries.add(entity.start);
      boundaries.add(entity.end);
      if (!background) {
        previousLead = entity;
        leadWords.push(entity);
        leads[lead].words.push(entity);
        finalEnd = Math.max(finalEnd, entity.end);
      }
    }
  }
  // Suffix minima and prefix maxima bound a contiguous slice in display order.
  for (let i = earliestStarts.length - 2; i >= 0; i--)
    earliestStarts[i] = Math.min(earliestStarts[i], earliestStarts[i + 1]);
  return { phrases, earliestStarts, latestEnds, leadEnds, leads, leadWords, byKey, finalEnd, boundaries: [...boundaries].sort((a, b) => a - b) };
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
  const line = Math.min(upperBound(prepared.leadEnds, time), leads.length - 1);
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
  const range = currentLineOnly || count < 1 ? undefined : wordWindow(anchor.word, prepared.leadWords.length, count);
  const firstLead = range ? prepared.leadWords[range.first].lead : anchor.line;
  const lastLead = range ? prepared.leadWords[range.last].lead : anchor.line;
  const shown: Entity[] = [];
  const { phrases, earliestStarts, latestEnds, leads } = prepared;
  let from = upperBound(latestEnds, time);
  let to = upperBound(earliestStarts, time);
  if (!currentLineOnly && anchor.line >= 0) {
    // Also include whole leads at the edges of the word window.
    from = Math.min(from, leads[firstLead].firstPhrase);
    to = Math.max(to, leads[lastLead + 1]?.firstPhrase ?? phrases.length);
  }
  // Only the edges of the sliding word window can cut through a lead phrase.
  for (let index = from; index < to; index++) {
    const phrase = phrases[index];
    const first = phrase[0];
    if (!first) continue;
    if (currentLineOnly) {
      const lead = leads[first.lead];
      const active = lead.start - GRAVITY.presenceFadeMs <= time && time < lead.end;
      const backing = first.background && first.phraseStart <= time && time < first.phraseEnd;
      if (active || backing) shown.push(...phrase);
    } else if (first.lead === anchor.line) {
      shown.push(...phrase);
    } else if (first.background) {
      const inWindow = firstLead <= first.lead && first.lead <= lastLead;
      const approaching = first.phraseStart - MAX_LINK_TRAVEL_MS - LINK_LEAD_MS <= time;
      if (inWindow || (approaching && time < first.phraseEnd)) shown.push(...phrase);
    } else if (range) {
      const start = Math.max(0, range.first - first.index);
      const end = Math.min(phrase.length, range.last - first.index + 1);
      for (let i = start; i < end; i++) shown.push(phrase[i]);
    }
  }
  return shown;
}
