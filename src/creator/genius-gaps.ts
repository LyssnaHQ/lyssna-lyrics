import type { CreatorLine, GeniusAlignment } from "./ttml-creator-model";
import { tokenize, unmark, type Token, type GeniusWord } from "./genius-tokens";
import { fixFromGenius, looseWord } from "./genius-fixes";
import { sameWord } from "./word-alignment";

export interface MissingLine {
  /** The draft line it goes after; -1 is before the first. */
  after: number;
  text: string;
  background: boolean;
  voice?: string;
}

/**
 * What Genius sings that the draft leaves out: a bracketed part or the
 * rest of a Genius line with none of its words in the draft. Each goes
 * after the draft line holding the Genius words just before it.
 */
function vocalParts(raw: string) {
  if (!/[(（]/.test(raw)) return [{ text: raw, background: false }];
  // Bracketed parts and the words between them, as Genius sets them.
  const parts: { text: string; background: boolean }[] = [];
  let depth = 0;
  let start = 0;
  function end(at: number, background: boolean) {
    const text = raw.slice(start, at);
    if (text.trim()) parts.push({ text, background });
    start = at + 1;
  }
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (char === "(" || char === "（") {
      if (depth++ === 0) end(i, false);
    } else if ((char === ")" || char === "）") && depth > 0) {
      if (--depth === 0) end(i, true);
    }
  }
  end(raw.length, depth > 0);
  return parts;
}

// Consume the first available match for each word, in draft order.
// A backing part needs half its words in one line. A line correction
// requires every word, allowing numbers written out in either version.
function covers(tokens: Token[][], start: number, end: number, words: GeniusWord[], backing: boolean) {
  const left: string[] = [];
  for (let i = Math.max(0, start); i < end && i < tokens.length; i++)
    for (const token of tokens[i]) left.push(token.word);
  let needed = backing ? words.length / 2 : words.length;
  let first = 0;
  for (let j = 0; j < words.length; j++) {
    if (words.length - j < needed) return false;
    const word = words[j].word;
    for (let at = first; at < left.length; at++) {
      const candidate = left[at];
      if (!candidate || !(backing ? sameWord(candidate, word) : looseWord(candidate, word))) continue;
      if (--needed <= 0) return true;
      // Tokens always have a nonempty normalized word.
      left[at] = "";
      if (at === first) first++;
      break;
    }
  }
  return false;
}

function nearby(tokens: Token[][], after: number, words: GeniusWord[]) {
  for (let i = Math.max(0, after - 4); i < tokens.length && i <= after + 4; i++)
    if (covers(tokens, i, i + 1, words, true)) return true;
  return false;
}

/** Missing Genius parts and existing draft lines with missing words. */
export function geniusGaps(lines: CreatorLine[], { tokensOf, theirs, lyrics }: GeniusAlignment) {
  const missing: MissingLine[] = [];
  const differs = new Map<number, string[]>();
  let next = 0;
  let after = -1;
  for (const { raw, size } of lyrics) {
    if (!size) continue;
    const parts = vocalParts(raw);
    for (const each of parts) {
      const words = parts.length === 1 ? size : tokenize(each.text).length;
      const own = theirs.slice(next, next + words);
      next += words;
      if (!own.length) continue;
      let first = lines.length, last = -1, kept = 0;
      for (const word of own) {
        const line = word.draftLine;
        if (line === undefined) continue;
        first = Math.min(first, line);
        last = Math.max(last, line);
        kept++;
      }
      // A backing line comes after its lead in the draft even where Genius
      // brackets it first, so the in-order match can miss it; its words in
      // a line nearby mean it's there.
      const bare = unmark(each.text)
        .trim()
        .replace(/^[,，、\s]+|[,，、\s]+$/gu, "")
        .replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
      if (kept * 4 < own.length && !nearby(tokensOf, after, own)) {
        if (bare)
          missing.push({
            after,
            text: bare,
            background: each.background,
            voice: own[0].voice,
          });
      } else if (kept && bare && !covers(tokensOf, first - 1, last + 2, own, false)) {
        const parts = differs.get(first) ?? [];
        parts.push(each.background ? `(${bare})` : bare);
        differs.set(first, parts);
      }
      after = Math.max(after, last);
    }
  }
  return {
    missing,
    differs: [...differs]
      .sort((a, b) => a[0] - b[0])
      .map(([line, parts]) => {
        const genius = parts.join(" ");
        return {
          line,
          text: lines[line].units.map((unit) => unit.text).join(" "),
          genius,
          fixable: !!fixFromGenius(lines[line], genius),
        };
      }),
  };
}
