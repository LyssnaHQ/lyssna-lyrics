import type { CreatorLine } from "./ttml-creator-model";

// Lyssna marks Genius's italic and bold with these when asked to.
const STYLE_MARKS: Record<string, [style: number, opens: boolean]> = {
  "\uE000": [1, true],
  "\uE001": [1, false],
  "\uE002": [2, true],
  "\uE003": [2, false],
};
export const unmark = (text: string) => text.replace(/[\uE000-\uE003]/g, "");

/** Styled text with each line reopening the styles still running into it. */
export function balanceStyles(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (!/[\uE000-\uE003]/.test(text)) return lines;
  const on = new Set<number>();
  return lines.map((line) => {
    let open = "";
    for (const style of on) open += style === 1 ? "\uE000" : "\uE002";
    for (const char of line.match(/[\uE000-\uE003]/g) ?? []) {
      const [style, starts] = STYLE_MARKS[char];
      if (starts) on.add(style);
      else on.delete(style);
    }
    return open + line;
  });
}

/**
 * Who sings a word in Genius's style: plain is the section's first voice;
 * italic and bold are whoever its header sets in that style, else the
 * second and third voice.
 */
export function styleVoice(
  style: number,
  voices: string[],
  styled?: { italic?: string; bold?: string },
) {
  if (voices.length < 2) return;
  if (style === 1) return styled?.italic ?? voices[1];
  if (style === 2) return styled?.bold ?? voices[2];
  return voices[0];
}

/** The voices a styled header line sets in italic and in bold. */
export function headerStyles(raw: string, voices: string[]) {
  const named = (open: string, close: string) => {
    const spans = [...raw.matchAll(new RegExp(`${open}([^${close}]*)${close}`, "g"))]
      .map((match) => match[1].replace(/^[\s,&]+|[\s,&\]]+$/g, ""))
      .filter(Boolean);
    return voices.find((voice) => spans.includes(voice));
  };
  return { italic: named("\uE000", "\uE001"), bold: named("\uE002", "\uE003") };
}

export const plain = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export type GeniusWord = {
  /** Matched draft line, if any. */
  draftLine?: number;
  sourceLine: number;
  word: string;
  voices: string[];
  voice?: string;
  group: number;
  /** Starts its Genius line with a capital. */
  capital: boolean;
  /** Which Genius section it is in, counting headers. */
  section: number;
};

export interface Token {
  /** Present only on draft tokens after alignment. */
  match?: GeniusWord;
  word: string;
  /** As written. */
  text: string;
  /** 0 plain, 1 italic, 2 bold. */
  style: number;
  /** The bracketed run it sits in, or -1. */
  group: number;
  units: number[];
}

// Kana and kanji have no spaces, and Genius and a draft break them into
// words differently, so each is matched on its own.
export const OWN_WORD = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/u;
const WORD_CHAR = /[\p{L}\p{N}\p{M}'’]/u;
// Genius swaps some Latin letters in its lyrics for Cyrillic twins.
const TWINS: Record<string, string> = {
  а: "a",
  е: "e",
  о: "o",
  р: "p",
  с: "c",
  у: "y",
  х: "x",
  і: "i",
  ј: "j",
  ѕ: "s",
  ԁ: "d",
  ӏ: "l",
};
const simpleWord = /^[a-zA-Z0-9]+$/;
export const wordOf = (text: string) => {
  if (simpleWord.test(text)) return text.toLowerCase();
  const word = plain(text);
  return /[a-z]/.test(word)
    ? word.replace(/[аеорсухіјѕԁӏ]/g, (twin) => TWINS[twin])
    : word;
};

export function tokenize(input: string | CreatorLine, count = { groups: 0 }): Token[] {
  const tokens: Token[] = [];
  let italic = false;
  let bold = false;
  let depth = 0;
  let group = -1;
  let current = "";
  let style = 0;
  let inGroup = -1;
  let units: number[] = [];
  const end = () => {
    if (!current) return;
    const word = wordOf(current);
    if (word) tokens.push({ word, text: current, style, group: inGroup, units, match: undefined });
    current = "";
    units = [];
  };
  function append(text: string, unit: number) {
    if (!current) {
      style = bold ? 2 : italic ? 1 : 0;
      inGroup = depth > 0 ? group : -1;
    }
    current += text;
    if (unit >= 0 && units[units.length - 1] !== unit) units.push(unit);
  }
  function scan(text: string, unit: number) {
    if (unit >= 0 && simpleWord.test(text)) {
      append(text, unit);
      return;
    }
    for (const char of text) {
      if (WORD_CHAR.test(char)) {
        const own = char.charCodeAt(0) >= 128 && OWN_WORD.test(char);
        if (own) end();
        append(char, unit);
        if (own) end();
        continue;
      }
      end();
      if (char === " ") continue;
      if (char === "(" || char === "（") {
        if (depth++ === 0) group = count.groups++;
      } else if (char === ")" || char === "）") depth = Math.max(0, depth - 1);
      const mark = STYLE_MARKS[char];
      if (mark?.[0] === 1) italic = mark[1];
      else if (mark) bold = mark[1];
    }
  }
  if (typeof input === "string") scan(input, -1);
  else {
    for (let index = 0; index < input.units.length; index++) {
      const unit = input.units[index];
      if (!unit.joined) end();
      scan(unit.text, index);
    }
  }
  end();
  return tokens;
}
