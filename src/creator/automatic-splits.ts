import { hasKana } from "./creator-text";
export { hasKana };
import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { divided } from "./unit-splits";
import { cutAt, recutSplit, refineBeats, suggestSplit, symbolPieces } from "./ttml-syllables";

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
function separateWords(unit: CreatorUnit) {
  if (unit.roman || !/\S\s+\S/u.test(unit.text)) return;
  const words = unit.text.trim().split(/\s+/u);
  if (words.some(word => !/[\p{L}\p{N}]/u.test(word))) return;
  if (unit.start !== undefined && unit.end !== undefined && unit.end - unit.start < words.length) return;
  return words.map(text => ({ text, joined: false }));
}

/** Only look up whole words, even when the draft already has several beats. */
export function splitAllWords(lines: CreatorLine[]): CreatorLine[] {
  const suggestions = new Map<string, number[]>();
  return splitLines(lines, original => {
    const input = expand(original, separateWords);
    let output: CreatorUnit[] | undefined;
    for (let first = 0, end; first < input.length; first = end) {
      end = first + 1;
      while (input[end]?.joined) end++;
      let beats: string[][] | undefined;
      if (end > first + 1) {
        const word = input.slice(first, end);
        if (word.every(unit => unit.text && !unit.roman && unit.sungBy === word[0].sungBy)) {
          const parts = word.map(unit => unit.text);
          beats = refineBeats(parts, suggestSplit(parts.join(""), undefined, suggestions), word);
        }
      }
      for (let i = first; i < end; i++) {
        const unit = input[i];
        let parts = beats?.[i - first];
        if (end === first + 1 && !unit.roman) {
          const cuts = suggestSplit(unit.text, unit, suggestions);
          if (cuts.length) parts = cutAt(unit.text, cuts);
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

// Edit a private slice. Unchanged words keep their original units.
function fixWord(word: CreatorUnit[]) {
  const original = word[0];
  const text: string[] = [];
  for (const unit of word) {
    if (!unit.text || unit.roman || unit.sungBy !== original.sungBy) return false;
    text.push(unit.text);
  }
  const parts = recutSplit(text, suggestSplit(text.join("")));
  if (parts === text) return false;
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== text[i]) word[i] = { ...word[i], text: parts[i] };
  }
  return true;
}

export function fixSplits(lines: CreatorLine[]) {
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
      if (fixWord(word)) {
        output ??= units.slice(0, first);
        count++;
      }
      if (output) for (const unit of word) output.push(unit);
    }
    return output ?? units;
  });
  return { lines: next, count };
}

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
