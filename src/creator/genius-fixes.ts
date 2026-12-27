import { joinText } from "../lyssna/word-groups";
import { OWN_WORD, unmark, wordOf } from "./genius-tokens";
import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { sameWord } from "./word-alignment";

const NUMBERS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];
// Numbers written either way ("4", "four") aren't a real difference.
// Every supported name has at least three letters, every numeral at most two digits.
const spells = (digits: string, name: string) =>
  digits.length <= 2 && name.length >= 3 && NUMBERS[+digits] === name && String(+digits) === digits;
export const looseWord = (a: string, b: string) =>
  sameWord(a, b) || spells(a, b) || spells(b, a);

const ownCharacters = new RegExp(OWN_WORD, "gu");
const core = (text: string) => text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’-]*/u)?.[0] ?? "";
const swappable = (text: string) => !!text && !OWN_WORD.test(text);

/** Keep timings and syllable boundaries. Only insert missing characters
 * or replace whole, unsplit words with a one-to-one match. */
export function fixFromGenius(line: CreatorLine, genius: string): CreatorLine | undefined {
  const text = unmark(genius);
  const own = text.match(ownCharacters);
  if (own) {
    const added = addCharacters(line, text);
    if (added) return added;
  }
  if (joinText(line.units).match(ownCharacters)?.join("") !== own?.join("")) return;
  return swapWords(line, text);
}

function swapWords(line: CreatorLine, text: string): CreatorLine | undefined {
  const theirs = text.split(/\s+/).map(core).filter(swappable);
  let units: CreatorUnit[] | undefined;
  let at = 0;
  for (let first = 0, end = 0; first < line.units.length; first = end) {
    end = first + 1;
    while (end < line.units.length && line.units[end].joined) end++;
    const unit = line.units[first];
    const mine = core(end === first + 1 ? unit.text : joinText(line.units, first, end));
    if (!swappable(mine)) continue;
    if (at === theirs.length) return;
    let wanted = theirs[at++];
    if (end > first + 1 || looseWord(wordOf(mine), wordOf(wanted))) continue;
    // Keep the draft's capitalisation of the word's first letter.
    if (mine[0] !== mine[0].toLowerCase())
      wanted = wanted[0].toUpperCase() + wanted.slice(1);
    else if (wanted[0] !== wanted[0].toLowerCase() && at > 1)
      wanted = wanted[0].toLowerCase() + wanted.slice(1);
    units ??= line.units.slice();
    units[first] = { ...unit, text: unit.text.replace(mine, wanted) };
  }
  if (units && at === theirs.length) return { ...line, units };
}

function addCharacters(line: CreatorLine, text: string): CreatorLine | undefined {
  const letters = text.match(/[\p{L}\p{N}]/gu) ?? [];
  let next = 0, previousUnit = 0, previousEnd = 0;
  let units: CreatorUnit[] | undefined;
  let edited = -1, cursor = 0, prefix = "";
  function finishUnit() {
    const unit = line.units[edited];
    if (unit && units) units[edited] = { ...unit, text: prefix + unit.text.slice(cursor) };
  }
  // Insert after the previous matching letter, before any punctuation.
  // Offsets refer to the original UTF-16 string, including surrogate pairs.
  function insertBefore(target?: string) {
    let extra = "";
    while (next < letters.length && letters[next].toLowerCase() !== target) {
      if (!OWN_WORD.test(letters[next])) return false;
      extra += letters[next++];
    }
    if (extra) {
      units ??= line.units.slice();
      if (edited !== previousUnit) {
        finishUnit();
        edited = previousUnit;
        cursor = 0;
        prefix = "";
      }
      prefix += (line.units[edited]?.text.slice(cursor, previousEnd) ?? "") + extra;
      cursor = previousEnd;
    }
    return true;
  }
  for (let i = 0; i < line.units.length; i++) {
    let end = 0;
    for (const char of line.units[i].text) {
      end += char.length;
      if (!/[\p{L}\p{N}]/u.test(char)) continue;
      if (!insertBefore(char.toLowerCase()) || next === letters.length) return;
      next++;
      previousUnit = i;
      previousEnd = end;
    }
  }
  if (!insertBefore() || !units) return;
  finishUnit();
  return { ...line, units };
}
