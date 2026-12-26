import { prefixTable } from "../prefix-table";
import dictionary from "./gibberish-dictionary.txt?raw&gibberish";

/* Gibberish, from Spicy Lyrics' Unique Word Filters: lyrics respelled the
 * way someone who doesn't speak the language might write down what they
 * hear ("We know me chain sama" becomes "Wenomechainsama"). Ported from
 * the pixels-spicy-lyrics fork's src/utils/Lyrics/GibberishTransform.ts
 * (iPixelGalaxy/spicy-lyrics a60aa34, AGPL-3.0): the dictionary, the
 * phonetic rules for words it lacks, t/d + y blending and the joining.
 *
 * Output matches the fork's: lower case, no punctuation, words joined.
 * Lyssna changes: a word timed in syllables is respelled whole and then
 * shared back out over its syllables, where the fork respelled each
 * syllable alone ("beau-ti-ful" missed the dictionary's "byutifo"); curly
 * apostrophes and accents are read like plain ones; and words with no
 * Latin letters, such as Japanese or Korean, are left as written. */

// Phonetic rules for words missing from the dictionary, in the fork's order.
const RULES: [RegExp, string][] = [
  [/ough/g, "o"],
  [/augh/g, "af"],
  [/ight/g, "ai"],
  [/ould/g, "u"],
  [/tion/g, "shun"],
  [/sion/g, "shun"],
  [/cious/g, "shus"],
  [/tious/g, "shus"],
  [/ious/g, "yus"],
  [/eous/g, "yus"],
  [/ture/g, "cha"],
  [/sure/g, "sha"],
  [/wh/g, "w"],
  [/ck/g, "k"],
  [/ph/g, "f"],
  [/gh/g, ""],
  [/kn/g, "n"],
  [/wr/g, "r"],
  [/mb$/g, "m"],
  [/mn/g, "n"],
  [/th/g, "t"],
  [/ness$/g, "nes"],
  [/ment$/g, "men"],
  [/able$/g, "abo"],
  [/ible$/g, "ibo"],
  [/ble$/g, "bo"],
  [/ple$/g, "po"],
  [/tle$/g, "to"],
  [/ful$/g, "fo"],
  [/ally$/g, "ali"],
  [/ously$/g, "usli"],
  [/ely$/g, "li"],
  [/ly$/g, "li"],
  [/ery$/g, "ri"],
  [/ary$/g, "ari"],
  [/ory$/g, "ori"],
  [/ity$/g, "iti"],
  [/ety$/g, "eti"],
  [/ier$/g, "ia"],
  [/er$/g, "a"],
  [/or$/g, "a"],
  [/ar$/g, "a"],
  [/our$/g, "a"],
  [/re$/g, "a"],
  [/ied$/g, "id"],
  [/([aeiou])ted$/g, "$1d"],
  [/([aeiou])ded$/g, "$1d"],
  [/([^aeiou])ed$/g, "$1"],
  [/ing$/g, "in"],
  [/eigh/g, "e"],
  [/ea/g, "e"],
  [/oo/g, "u"],
  [/ee/g, "i"],
  [/ie/g, "i"],
  [/ei/g, "e"],
  [/ou/g, "u"],
  [/oi/g, "oy"],
  [/au/g, "o"],
  [/aw/g, "o"],
  [/ow/g, "o"],
  [/ai/g, "e"],
  [/ay$/g, "e"],
  [/([bcdfghjklmnpqrstvwxyz])\1/g, "$1"],
  [/([bcdfghjklmnpqrstvwxyz])e$/g, "$1"],
];

const DOUBLE_CONSONANT = /([bcdfghjklmnpqrstvwxyz])\1/g;
/** Lower case, accents dropped, curly apostrophes made straight. */
function plain(text: string) {
  if (!/[^\x00-\x7f]|\x60/.test(text)) return text.toLowerCase();
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[‘’ʼ`]/g, "'")
    .toLowerCase();
}

// The build follows replacement chains in dictionary order.
const spellings = prefixTable(dictionary);
function lookUp(word: string): string | null {
  return spellings(word).get(word) ?? null;
}

/** One hyphen-free part of a word: the dictionary, then phonetic rules. */
function respellPart(part: string) {
  const word = part.replace(/[^a-z0-9']/g, "").replace(/^'+|'+$/g, "");
  const known = lookUp(word);
  if (known !== null) return known;
  // The fork's entries also matched words inside apostrophes ("nothin'").
  let text = word;
  if (word.includes("'")) {
    const pieces = word.split("'");
    const spelled = pieces.map(lookUp);
    if (spelled.some(piece => piece !== null))
      return spelled.map((piece, index) => piece ?? pieces[index]).join("");
    text = pieces.join("");
  }
  for (const [pattern, spelling] of RULES)
    text = text.replace(pattern, spelling);
  return text;
}

/** A word's respelling, or null when it has no Latin letters to respell. */
function respellWord(text: string): string | null {
  if (!/[a-z]/.test(text)) return null;
  if (!/[-‐-―]/.test(text)) return respellPart(text);
  return text
    .split(/[-‐-―]/)
    .map(respellPart)
    .join("");
}

/** Respelled words, joined without spaces as in the fork: each output
 *  holds one word's spelling. Words that are not respelled keep their own
 *  text and spacing. */
export function gibberishWords(words: string[]): string[] {
  const out: string[] = [];
  let previous = "";
  for (const word of words) {
    const current = plain(word);
    let text = respellWord(current);
    const last = out.length - 1;
    if (previous) {
      // Finish the preceding word only after applying the join.
      if (text !== null) {
        if (/^y[aeiou]/.test(current)) {
          const end = previous.replace(/[^a-z]+$/, "").slice(-1);
          if (end === "t" || end === "d") out[last] += end === "t" ? "ch" : "j";
        }
        const before = out[last].slice(-1);
        if (text[0] === before && /[bcdfghjklmnpqrstvwxyz]/.test(before)) text = text.slice(1);
      }
      out[last] = out[last].replace(DOUBLE_CONSONANT, "$1");
    }
    out.push(text ?? word);
    previous = text === null ? "" : current;
  }
  if (previous) out[out.length - 1] = out[out.length - 1].replace(DOUBLE_CONSONANT, "$1");
  return out;
}

/** A whole line respelled. */
export function gibberishLine(text: string): string {
  const words = text.match(/\S+\s*/g);
  return words ? gibberishWords(words).join("") : text;
}

/** Words timed in syllables: each word is respelled whole, then its
 *  spelling is shared over its syllables by their share of the letters.
 *  As in the lyrics renderer, a space before or after a syllable ends a
 *  word. */
export function gibberishSyllables(syllables: string[]): string[] {
  const out: string[] = [];
  for (let start = 0; start < syllables.length;) {
    let end = start + 1;
    let word = syllables[start];
    while (end < syllables.length && !/\s$/.test(syllables[end - 1]) && !/^\s/.test(syllables[end]))
      word += syllables[end++];

    // Timed words stand alone. Only whole lines blend across words.
    const spelling = respellWord(plain(word));
    if (spelling === null) {
      for (let i = start; i < end; i++) out.push(syllables[i]);
    } else {
      const text = spelling.replace(DOUBLE_CONSONANT, "$1");
      if (end === start + 1) out.push(text);
      else distribute(text, syllables, start, end, out);
    }
    start = end;
  }
  return out;
}

function distribute(text: string, syllables: string[], start: number, end: number, out: string[]) {
  const weights: number[] = [];
  let total = 0;
  for (let i = start; i < end; i++) {
    total += syllables[i].replace(/[^\p{L}\p{N}]/gu, "").length || 1;
    weights.push(total);
  }
  let used = 0;
  for (const weight of weights) {
    const next = Math.round(text.length * weight / total);
    out.push(text.slice(used, next));
    used = next;
  }
}
