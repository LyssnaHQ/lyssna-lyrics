import { splitGraphemes } from "../segmentation";
import { isEmphasis, type AnimatedWord } from "./lyric-motion";
import type { Word } from "./types";
import { joinedWords, joinText } from "./word-groups";

interface Piece {
  text: string;
  start: number;
  end: number;
  words: AnimatedWord[];
}

const dashEnd = /[-‐‑‒–—―]$/u;
const dashStart = /^[-‐‑‒–—―]/u;

/** Share a single timed word across its hyphenated parts by letter count.
 * Held words keep the original animation clock across all fragments. */
function splitWord(pieces: Piece[], word: Word, parts: string[]) {
  const { start_ms: start, end_ms: end } = word;
  const held = isEmphasis(word, word.text.trimStart());
  const weights = parts.map(part => splitGraphemes(part).length);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let used = 0;
  for (let index = 0; index < parts.length; index++) {
    const text = parts[index];
    const from = Math.round(start + ((end - start) * used) / total);
    const offset = used;
    used += weights[index];
    const to = index === parts.length - 1 ? end : Math.round(start + ((end - start) * used) / total);
    pieces.push({
      text, start: from, end: to,
      words: [{
        ...word, text,
        start_ms: held ? start : from,
        end_ms: held ? end : to,
        letterOffset: held ? offset : undefined,
        letterCount: held ? total : undefined,
      }],
    });
  }
}

/** Whitespace and dashes separate floating pieces. Trim only the outer
 * syllables so the rotated paint box ends with the last sung letter. */
export function gravityPieces(words: Word[]) {
  const pieces: Piece[] = [];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    const last = words[i], next = words[i + 1];
    // joinedWords has already excluded whitespace on both sides of this boundary.
    if (next && joinedWords(last, next) && !dashEnd.test(last.text) && !dashStart.test(next.text)) continue;

    const first = words[start];
    const text = start === i ? first.text.trim() : joinText(words, start, i + 1).trim();
    if (text) {
      const parts = start === i && /[-‐‑‒–—―]/u.test(text) ? text.match(/[^-‐‑‒–—―]+[-‐‑‒–—―]*/gu) : null;
      if (parts && parts.length > 1) {
        splitWord(pieces, first, parts);
      } else {
        const group = start === i ? [{ ...first, text }] : words.slice(start, i + 1);
        if (start !== i) {
          group[0] = { ...first, text: first.text.trimStart() };
          group[i - start] = { ...last, text: last.text.trimEnd() };
        }
        pieces.push({ text, start: first.start_ms, end: last.end_ms, words: group });
      }
    }
    start = i + 1;
  }
  return pieces;
}
