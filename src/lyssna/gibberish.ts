import { phoneticSpelling, withoutDoubles } from "./phonetic-spelling";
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

/** Lower case, accents dropped, curly apostrophes made straight. */
function plain(text: string) {
  if (!/[^\x00-\x7f]|\x60/.test(text)) return text.toLowerCase();
  const decomposed = text.normalize("NFD").toLowerCase();
  if (!/[a-z]/.test(decomposed)) return "";
  const base = decomposed.replace(/\p{M}/gu, "");
  return base.replace(/[‘’ʼ`]/g, "'");
}

// The build follows replacement chains in dictionary order.
const spellings = prefixTable(dictionary, true);
function lookUp(word: string): string | null {
  return spellings(word).get(word) ?? null;
}

/** One hyphen-free part of a word: the dictionary, then phonetic rules. */
function respellPart(part: string) {
  let word = part.replace(/[^a-z0-9']/g, "");
  if (word.startsWith("'") || word.endsWith("'")) word = word.replace(/^'+|'+$/g, "");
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
  return phoneticSpelling(text);
}

/** A word's respelling, or null when it has no Latin letters to respell. */
function respellWord(text: string): string | null {
  // The common unpunctuated form needs neither splitting nor cleanup.
  if (/^[a-z]+ ?$/.test(text)) {
    const word = text.endsWith(" ") ? text.slice(0, -1) : text;
    return lookUp(word) ?? phoneticSpelling(word);
  }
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
      out[last] = withoutDoubles(out[last]);
    }
    out.push(text ?? word);
    previous = text === null ? "" : current;
  }
  if (previous) out[out.length - 1] = withoutDoubles(out[out.length - 1]);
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
      const text = withoutDoubles(spelling);
      if (end === start + 1) out.push(text);
      else distribute(text, syllables, start, end, out);
    }
    start = end;
  }
  return out;
}

function weight(text: string) {
  if (text.length <= 1) return 1;
  return text.replace(/[^\p{L}\p{N}]/gu, "").length || 1;
}

function distribute(text: string, syllables: string[], start: number, end: number, out: string[]) {
  const weights: number[] = [];
  let total = 0;
  for (let i = start; i < end - 1; i++) {
    total += weight(syllables[i]);
    weights.push(total);
  }
  total += weight(syllables[end - 1]);
  let used = 0;
  for (const endWeight of weights) {
    const next = Math.round(text.length * endWeight / total);
    out.push(text.slice(used, next));
    used = next;
  }
  out.push(text.slice(used));
}
