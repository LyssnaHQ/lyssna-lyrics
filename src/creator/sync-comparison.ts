import { sameVoiceColors } from "./voice-palette";
import type { EditKind } from "./review-diff";
import { compareLines } from "./sequence-alignment";
import type { Line, Word } from "./types";

export type Row = { before?: Line; after?: Line; changes: EditKind[]; splits: ReadonlySet<number>; times: ReadonlySet<number> };
export const heading = (line: Line) => [line.section, line.section_singer].filter(Boolean).join(" - ");
const moved = (a: number, b: number) => Math.abs(a - b) > 1;

// TTML spaces separate words. Adjacent timed spans within one word are syllables.
function visitWords(line: Line, visit: (part: Word, index: number, group: number, first: boolean) => void) {
  let space = true, group = -1;
  for (let i = 0; i < line.words.length; i++) {
    const part = line.words[i];
    if (!part.text.trim()) {
      space ||= /\s/u.test(part.text);
      continue;
    }
    const first = space || /^\s/u.test(part.text);
    if (first) group++;
    visit(part, i, group, first);
    space = /\s$/u.test(part.text);
  }
}

export function words(line: Line) {
  const groups: Word[][] = [];
  visitWords(line, (part, _, group) => (groups[group] ??= []).push(part));
  return groups;
}

// The final part ends the word and doesn't represent an internal cut.
function differentCuts(left: Word[], right: Word[]) {
  if (left.length !== right.length) return true;
  for (let i = 0; i < left.length - 1; i++) {
    if (left[i].text.trim().length !== right[i].text.trim().length) return true;
  }
  return false;
}

export const voice = (line: Line, part: Word) => part.sung_by ?? line.sung_by ?? "first";
function vocals(line: Line) {
  const runs: { singer: string; start: number }[] = [];
  let offset = 0;
  for (const part of line.words) {
    const length = part.text.replace(/[\p{P}\s]/gu, "").length;
    if (!length) continue;
    const singer = voice(line, part);
    if (runs.at(-1)?.singer !== singer) runs.push({ singer, start: offset });
    offset += length;
  }
  return runs;
}

function sameVocals(a: Line, b: Line, sameParts: boolean) {
  if (a.opposite !== b.opposite) return false;
  if (!sameVoiceColors(a.voiceColors, b.voiceColors)) return false;
  // Timing changes alone cannot alter singer runs. When syllables change,
  // compare the original punctuation-free offsets instead of word indexes.
  if (sameParts && a.words.every((part, i) => voice(a, part) === voice(b, b.words[i]))) return true;
  const left = vocals(a), right = vocals(b);
  return left.length === right.length && left.every((run, i) =>
    run.singer === right[i].singer && run.start === right[i].start);
}

// Return whether any matching line or word still starts within 50 ms of
// the original. A shared offset is applied before checking individual edits.
function compareTiming(row: Row, a: Line, b: Line, sameParts: boolean, shift: number) {
  let splits: Set<number> | undefined;
  let times: Set<number> | undefined;
  const startMoved = moved(a.start_ms + shift, b.start_ms);
  let retained = Math.abs(a.start_ms + shift - b.start_ms) <= 50;
  if (sameParts) {
    // All word boundaries coincide, so compare timestamps in place.
    visitWords(a, (part, i, group, first) => {
      const other = b.words[i];
      if (first) retained ||= Math.abs(part.start_ms + shift - other.start_ms) <= 50;
      if (moved(part.start_ms + shift, other.start_ms) || moved(part.end_ms + shift, other.end_ms))
        (times ??= new Set()).add(group);
    });
  } else {
    const old = words(a), next = words(b);
    for (let k = 0; k < Math.max(old.length, next.length); k++) {
      const left = old[k], right = next[k];
      if (!left || !right) { (times ??= new Set()).add(k); continue; }
      const split = differentCuts(left, right);
      if (split) (splits ??= new Set()).add(k);
      const changed = moved(left[0].start_ms + shift, right[0].start_ms);
      retained ||= Math.abs(left[0].start_ms + shift - right[0].start_ms) <= 50;
      // Ignore new internal edges when only the syllable count changed.
      if (changed || moved(left.at(-1)!.end_ms + shift, right.at(-1)!.end_ms) ||
        (!split && left.some((part, n) => moved(part.start_ms + shift, right[n].start_ms) ||
          moved(part.end_ms + shift, right[n].end_ms)))) (times ??= new Set()).add(k);
    }
  }
  if (splits) {
    row.splits = splits;
    row.changes.push("Syllables");
  }
  if (times) row.times = times;
  if (times || startMoved || moved(a.end_ms + shift, b.end_ms)) row.changes.push("Timing");
  return retained;
}

export function compareSync(before: Line[], after: Line[], apple: boolean) {
  if (before.length * after.length > 4_000_000) throw new Error("Too many lines to compare.");
  const key = (line: Line) => (line.text.replace(/[\p{P}\s]/gu, "") || line.text).trim().toLowerCase();
  // Most rows have no per-word highlights. Only allocate a set on a change.
  const empty: ReadonlySet<number> = new Set();
  const rows: Row[] = [];
  const deltas: number[] = [];
  function add(before?: Line, after?: Line) {
    rows.push({ before, after, changes: [], splits: empty, times: empty });
    if (before && after) deltas.push(after.start_ms - before.start_ms);
  }
  compareLines(before, after, key, add, line => add(line), line => add(undefined, line));
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  const shift = deltas.length >= 4 && moved(median, 0) &&
    deltas.filter(d => !moved(d, median)).length >= deltas.length * 0.8 ? median : 0;
  const counts = new Map<EditKind, number>();
  let retained = false;
  for (const row of rows) {
    const { before: a, after: b, changes } = row;
    if (!a || !b) {
      changes.push((a ?? b)?.background ? "Background vocals" : "Lyrics");
      if ((a ?? b)?.section) changes.push("Sections");
    } else {
      if (a.text !== b.text) changes.push(a.background && b.background ? "Background vocals" : "Lyrics");
      if ((a.section !== b.section || a.section_singer !== b.section_singer) && heading(a) !== heading(b)) changes.push("Sections");
      if (a.background !== b.background) changes.push("Background vocals");
      const sameParts = a.words.length === b.words.length && a.words.every((part, i) => part.text === b.words[i].text);
      if (!sameVocals(a, b, sameParts)) changes.push("Singers");
      if (a.translation !== b.translation) changes.push("Translations");
      if (a.romanization !== b.romanization) changes.push("Romanization");
      if (compareTiming(row, a, b, sameParts, shift)) retained = true;
    }
    for (const change of changes) counts.set(change, (counts.get(change) ?? 0) + 1);
  }
  // Skip a complete retime. A uniform shift still uses the Apple sync.
  if (apple && deltas.length && !retained) return;
  return { rows, counts, shift };
}
