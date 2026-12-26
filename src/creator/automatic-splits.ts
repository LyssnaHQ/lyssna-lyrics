import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { divided } from "./unit-splits";
import { correctIng, correctedSplit, cutAt, learnedKey, refineBeats, suggestSplit, symbolPieces, type LearnedSplits } from "./ttml-syllables";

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
        keepWord = Array.isArray(learned[learnedKey(text)]);
        if (word.every(unit => unit.text && !unit.roman && unit.sungBy === word[0].sungBy)) {
          beats = refineBeats(parts, suggestSplit(text, learned), word);
        }
      }
      for (let i = first; i < end; i++) {
        const unit = input[i];
        let parts = beats?.[i - first];
        if (!parts && !unit.roman && !keepWord) {
          const cuts = suggestSplit(unit.text, learned, unit);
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

export function fixSplits(lines: CreatorLine[], learned: LearnedSplits) {
  let count = 0;
  const next = lines.map((line) => {
    let units: CreatorUnit[] | undefined;
    // Work backwards so rejoining a sound cannot shift later edits.
    for (let end = line.units.length, first = end; end > 0; end = first) {
      first = end - 1;
      while (first > 0 && line.units[first].joined) first--;
      if (end === first + 1) continue;
      const word = line.units.slice(first, end);
      if (word.some(unit => !unit.text || unit.roman || unit.sungBy !== word[0].sungBy)) continue;
      const parts = correctedSplit(word.map(unit => unit.text), learned);
      if (parts?.length === 1) {
        // Don't erase pauses or partial timing work.
        const untimed = word.every(unit => unit.start === undefined && unit.end === undefined);
        const continuous = word.every((unit, i) => unit.start !== undefined && unit.end !== undefined
          && (i === 0 || unit.start === word[i - 1].end));
        if (!untimed && !continuous) continue;
        units ??= [...line.units];
        units.splice(first, word.length, { ...word[0], text: parts[0], end: word.at(-1)!.end });
        count++;
        continue;
      }
      if (parts) {
        for (const [i, text] of parts.entries()) {
          if (text === word[i].text) continue;
          units ??= [...line.units];
          units[first + i] = { ...word[i], text };
        }
        if (parts.some((text, i) => text !== word[i].text)) count++;
        continue;
      }

      const index = end - 1;
      const suffix = line.units[index];
      const previous = line.units[index - 1];
      const fix = correctIng(previous, suffix);
      if (!fix) continue;
      const { stem, shift, consonant } = fix;
      units ??= [...line.units];
      units[index - 1] = {
        ...previous,
        text: stem,
        end: previous.end === undefined ? undefined : previous.end - shift,
      };
      units[index] = {
        ...suffix,
        text: consonant + suffix.text,
        start: suffix.start === undefined ? undefined : suffix.start - shift,
      };
      count++;
    }
    return units ? { ...line, units } : line;
  });
  return { lines: count ? next : lines, count };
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
