export type WordUnit = {
  text: string;
  isPartOfWord: boolean;
};

const CJK_CHARACTER_REGEX = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
// Precomposed Hangul syllables in a space-delimited word stay together.
// Keep jamo, punctuation and mixed scripts on the locale-aware path.
const HANGUL_SYLLABLES = /^[가-힣]+$/;
const HANGUL_ONLY_REGEX = /^\p{Script=Hangul}+$/u;
const wordSegmenters = new Map<string, Intl.Segmenter>();

export function getCjkSegmentationLocale(text: string): "ja" | "ko" | "zh" {
  if (/\p{Script=Hangul}/u.test(text)) return "ko";
  if (/\p{Script=Hiragana}|\p{Script=Katakana}/u.test(text)) return "ja";
  return "zh";
}

function appendToken(units: WordUnit[], token: string) {
  if (token.includes("-")) {
    const start = units.length;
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

function wordSegmenter(token: string) {
  const locale = getCjkSegmentationLocale(token);
  let segmenter = wordSegmenters.get(locale);
  if (!segmenter && typeof Intl.Segmenter === "function") {
    segmenter = new Intl.Segmenter(locale, { granularity: "word" });
    wordSegmenters.set(locale, segmenter);
  }
  return segmenter;
}

function splitCjk(token: string, splitHangul: boolean) {
  const units: WordUnit[] = [];
  // A lone all-Hangul token always becomes individual code points.
  const segmenter = splitHangul && HANGUL_ONLY_REGEX.test(token) ? undefined : wordSegmenter(token);
  if (segmenter) {
    const boundaries = segmenter.segment(token);
    for (let index = 0; index < token.length;) {
      const { segment } = boundaries.containing(index)!;
      index += segment.length;
      if (splitHangul && HANGUL_ONLY_REGEX.test(segment)) {
        for (const text of segment) units.push({ text, isPartOfWord: true });
      } else units.push({ text: segment, isPartOfWord: true });
    }
  } else {
    for (const text of token) units.push({ text, isPartOfWord: true });
  }
  units[units.length - 1].isPartOfWord = false;
  return units;
}

export function splitWords(text: string, splitConnectedCjk = true, cjkWords?: Map<string, WordUnit[]>): WordUnit[] {
  const tokens = text?.match(/\S+/g);
  if (!tokens) return [];
  const cjk = splitConnectedCjk && CJK_CHARACTER_REGEX.test(text);
  if (cjk && tokens.length === 1) return splitCjk(tokens[0], true);

  const units: WordUnit[] = [];
  for (const token of tokens) {
    if (!cjk || token.length === 1 || !CJK_CHARACTER_REGEX.test(token) ||
        (typeof Intl.Segmenter === "function" && HANGUL_SYLLABLES.test(token))) {
      appendToken(units, token);
      continue;
    }

    // Only multi-token lines share word boundaries. An isolated token
    // can have different Hangul splitting rules.
    let parts = cjkWords?.get(token);
    if (!parts) {
      parts = splitCjk(token, false);
      cjkWords?.set(token, parts);
    }
    for (const part of parts) units.push(part);
  }
  return units;
}

// Static timing and word generation share a cache for one conversion only.
export function createWordSplitter() {
  const cache = new Map<string, WordUnit[]>();
  const cjkWords = new Map<string, WordUnit[]>();
  return (text: string) => {
    let words = cache.get(text);
    if (!words) {
      words = splitWords(text, true, cjkWords);
      cache.set(text, words);
    }
    return words;
  };
}
