export type WordUnit = {
  text: string;
  isPartOfWord: boolean;
};

const CJK_CHARACTER_REGEX = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const HANGUL_ONLY_REGEX = /^\p{Script=Hangul}+$/u;
const wordSegmenters = new Map<string, Intl.Segmenter>();

export function getCjkSegmentationLocale(text: string): "ja" | "ko" | "zh" {
  if (/\p{Script=Hangul}/u.test(text)) return "ko";
  if (/\p{Script=Hiragana}|\p{Script=Katakana}/u.test(text)) return "ja";
  return "zh";
}

function appendToken(units: WordUnit[], token: string) {
  const start = units.length;
  if (token.includes("-")) {
    let first = 0;
    for (let i = 0; i < token.length; i++) {
      if (token[i] !== "-") continue;
      if (i > first) units.push({ text: token.slice(first, i + 1), isPartOfWord: true });
      first = i + 1;
    }
    if (first < token.length) units.push({ text: token.slice(first), isPartOfWord: false });
    if (units.length !== start) return;
  }
  // Preserve punctuation-only tokens even when every part was empty.
  units.push({ text: token, isPartOfWord: false });
}

function appendCjk(units: WordUnit[], token: string, splitHangul: boolean) {
  const locale = getCjkSegmentationLocale(token);
  let segmenter = wordSegmenters.get(locale);
  if (!segmenter && typeof Intl.Segmenter === "function") {
    segmenter = new Intl.Segmenter(locale, { granularity: "word" });
    wordSegmenters.set(locale, segmenter);
  }
  const start = units.length;
  if (segmenter) {
    for (const { segment } of segmenter.segment(token)) {
      if (splitHangul && HANGUL_ONLY_REGEX.test(segment)) {
        for (const text of segment) units.push({ text, isPartOfWord: true });
      } else if (segment) units.push({ text: segment, isPartOfWord: true });
    }
  } else {
    for (const text of token) units.push({ text, isPartOfWord: true });
  }
  if (units.length > start) units[units.length - 1].isPartOfWord = false;
}

export function splitWords(text: string, splitConnectedCjk = true): WordUnit[] {
  const trimmed = text?.trim();
  if (!trimmed) return [];
  const units: WordUnit[] = [];
  const tokens = trimmed.split(/\s+/);
  for (const token of tokens) {
    if (splitConnectedCjk && CJK_CHARACTER_REGEX.test(token)) appendCjk(units, token, tokens.length === 1);
    else appendToken(units, token);
  }
  return units;
}

// Static timing and word generation share a cache for one conversion only.
export function createWordSplitter() {
  const cache = new Map<string, WordUnit[]>();
  return (text: string) => {
    let words = cache.get(text);
    if (!words) {
      words = splitWords(text);
      cache.set(text, words);
    }
    return words;
  };
}
