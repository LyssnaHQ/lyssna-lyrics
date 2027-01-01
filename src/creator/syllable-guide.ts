import { isNumber, isString } from "../value-types";
import { cachedGuide } from "../cached-guide";

type Guide = {
  format: number; language: string; version: string; count: number;
  dictionary: Record<string, number | number[]>;
  rules: {
    min_piece_ms: number; min_split_ms: number; hyphen_bonus: number;
    alignment_tolerance_chars?: number;
  };
};

const key = "lyssna.syllables.en.v1";

function compile(guide: Guide, etag?: string) {
  const { rules, dictionary, version, count } = guide;
  const { min_piece_ms, min_split_ms, hyphen_bonus, alignment_tolerance_chars = 1 } = rules;
  if (guide.format !== 1 || guide.language !== "en" || !version || !isString(version) ||
      !Number.isSafeInteger(alignment_tolerance_chars) || alignment_tolerance_chars < 0 ||
      ![min_piece_ms, min_split_ms].every(n => Number.isSafeInteger(n) && n > 0) ||
      !Number.isFinite(hyphen_bonus) || !dictionary || typeof dictionary !== "object" || Array.isArray(dictionary))
    throw new Error("Unsupported syllable guide");
  // Reuse the own keys for validation. Object.entries would allocate
  // another array plus a pair per word before checking the first one.
  const words = Object.keys(dictionary);
  if (words.length !== count) throw new Error("Unsupported syllable guide");
  for (const word of words) {
    const value = dictionary[word];
    if (Number.isInteger(value) && isNumber(value) && value >= 0 && value < word.length) continue;
    if (!Array.isArray(value) || !value.length || !value.every(n => Number.isInteger(n) && n > 0) ||
        value.reduce((a, b) => a + b, 0) >= word.length) throw new Error("Invalid syllable entry");
  }
  Object.setPrototypeOf(dictionary, null);
  return { version, etag, dictionary, min_piece_ms, min_split_ms, hyphen_bonus, alignment_tolerance_chars };
}

// No suggestions until a validated API dictionary is available.
function fallback(): ReturnType<typeof compile> {
  return {
    version: "", etag: undefined, dictionary: Object.create(null),
    min_piece_ms: 120, min_split_ms: 240, hyphen_bonus: 2, alignment_tolerance_chars: 1,
  };
}

export const { get: syllableGuide, observe: observeSyllables, subscribe: subscribeSyllables } =
  cachedGuide(key, fallback, compile);
