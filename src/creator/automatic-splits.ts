import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { divided } from "./unit-splits";
import {
  correctIng, correctedSplit, cutAt, learnedKey, refineBeats, splitSuggestion, suggestSplit, symbolPieces,
  type LearnedSplits, type SplitSuggestion,
} from "./ttml-syllables";

// Preserve untouched lines and the original draft when there is nothing to split.
function splitLines(lines: CreatorLine[], split: (units: CreatorUnit[]) => CreatorUnit[]) {
  let next: CreatorLine[] | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const units = split(line.units);
    if (units === line.units) continue;
    next ??= lines.slice();
    next[i] = { ...line, units };
  }
  return next ?? lines;
}

function expand(units: CreatorUnit[], parts: (unit: CreatorUnit) => string[] | CreatorUnit[] | undefined) {
  let output: CreatorUnit[] | undefined;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    const cuts = parts(unit);
    if (cuts && cuts.length > 1) {
      output ??= units.slice(0, i);
      divided(unit, cuts, output);
    } else output?.push(unit);
  }
  return output ?? units;
}

// A single source span can contain several words, including the start or end
// of a word that continues in another span. Separate them before grouping beats.
function separateWords(unit: CreatorUnit, learned: LearnedSplits) {
  if (unit.roman || !/\S\s+\S/u.test(unit.text) || Array.isArray(learned[learnedKey(unit.text)])) return;
  const words = unit.text.trim().split(/\s+/u);
  if (words.some(word => !/[\p{L}\p{N}]/u.test(word))) return;
  if (unit.start !== undefined && unit.end !== undefined && unit.end - unit.start < words.length) return;
  return words.map(text => ({ text, joined: false }));
}

/** Refine each timed piece independently, keeping all existing boundaries. */
export function splitAllWords(
  lines: CreatorLine[],
  learned: LearnedSplits,
): CreatorLine[] {
  const suggestions = new Map<string, SplitSuggestion>();
  return splitLines(lines, original => {
    const input = expand(original, unit => separateWords(unit, learned));
    let output: CreatorUnit[] | undefined;
    for (let first = 0, end; first < input.length; first = end) {
      end = first + 1;
      while (input[end]?.joined) end++;
      let beats: string[][] | undefined;
      let keepWord = false;
      if (end > first + 1) {
        const word = input.slice(first, end);
        const parts = word.map(unit => unit.text);
        const text = parts.join("");
        if (word.every(unit => unit.text && !unit.roman && unit.sungBy === word[0].sungBy)) {
          const saved = splitSuggestion(text, learned, suggestions);
          keepWord = saved.custom;
          beats = refineBeats(parts, saved.cuts, word);
        } else keepWord = Array.isArray(learned[learnedKey(text)]);
      }
      for (let i = first; i < end; i++) {
        const unit = input[i];
        let parts = beats?.[i - first];
        if (!parts && !unit.roman && !keepWord) {
          const cuts = suggestSplit(unit.text, learned, unit, suggestions);
          if (cuts.length) parts = cutAt(unit.text, cuts).filter(Boolean);
        }
        if (parts && parts.length > 1) {
          output ??= input.slice(0, i);
          divided(unit, parts, output);
        } else if (parts?.length && parts[0] !== unit.text) {
          output ??= input.slice(0, i);
          output.push({ ...unit, text: parts[0] });
        } else output?.push(unit);
      }
    }
    return output ?? input;
  });
}

function canMerge(word: CreatorUnit[]) {
  const untimed = word[0].start === undefined;
  for (let i = 0; i < word.length; i++) {
    const { start, end } = word[i];
    if (untimed) {
      if (start !== undefined || end !== undefined) return false;
    } else if (start === undefined || end === undefined || (i > 0 && start !== word[i - 1].end)) return false;
  }
  return true;
}

// Edit a private slice. Unchanged words keep their original units.
function fixWord(word: CreatorUnit[], learned: LearnedSplits) {
  const original = word[0];
  const text: string[] = [];
  for (const unit of word) {
    if (!unit.text || unit.roman || unit.sungBy !== original.sungBy) return false;
    text.push(unit.text);
  }
  const parts = correctedSplit(text, learned);
  if (parts === text) return false;
  if (parts?.length === 1) {
    // Don't erase pauses or partial timing work.
    if (!canMerge(word)) return false;
    word[0] = { ...original, text: parts[0], end: word.at(-1)!.end };
    word.length = 1;
    return true;
  }
  if (parts) {
    let changed = false;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === text[i]) continue;
      word[i] = { ...word[i], text: parts[i] };
      changed = true;
    }
    return changed;
  }

  const last = word.length - 1;
  const previous = word[last - 1];
  const suffix = word[last];
  const fix = correctIng(previous, suffix);
  if (!fix) return false;
  const { stem, shift, consonant } = fix;
  word[last - 1] = {
    ...previous,
    text: stem,
    end: previous.end === undefined ? undefined : previous.end - shift,
  };
  word[last] = {
    ...suffix,
    text: consonant + suffix.text,
    start: suffix.start === undefined ? undefined : suffix.start - shift,
  };
  return true;
}

export function fixSplits(lines: CreatorLine[], learned: LearnedSplits) {
  let count = 0;
  const next = splitLines(lines, units => {
    let output: CreatorUnit[] | undefined;
    for (let first = 0, end; first < units.length; first = end) {
      end = first + 1;
      while (units[end]?.joined) end++;
      if (end === first + 1) {
        output?.push(units[first]);
        continue;
      }
      const word = units.slice(first, end);
      if (fixWord(word, learned)) {
        output ??= units.slice(0, first);
        count++;
      }
      if (output) for (const unit of word) output.push(unit);
    }
    return output ?? units;
  });
  return { lines: next, count };
}

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

export const hasKana = (unit: CreatorUnit) => KANA.test(unit.text);

/**
 * Cuts Japanese words into one piece per symbol, as typed lyrics are:
 * small kana and ー stay with their mora. Words with a reading keep it and
 * stay whole. Returns `lines` itself when nothing changed.
 */
export function splitJapanese(lines: CreatorLine[]): CreatorLine[] {
  return splitLines(lines, units => expand(units, unit => {
    if (unit.roman || unit.text.length < 2 || (!hasKana(unit) && !/\p{Script=Han}/u.test(unit.text))) return;
    return symbolPieces(unit.text).filter(Boolean);
  }));
}
