import { cachedGuide } from "../cached-guide";

type Pattern = { source: string; flags: string };
type Guide = {
  format: number; language: string; version: string; count: number;
  speech: { engine: string; version: string };
  dictionary: Record<string, number | number[]>;
  rules: {
    single_sound: Pattern; consonant_initials: Pattern; not_initials: Pattern; ing_suffix: Pattern;
    initials_max_letters: number; min_piece_ms: number; min_split_ms: number; hyphen_bonus: number;
    ing_shift_ms?: number; alignment_tolerance_chars?: number;
    fallbacks: { suffix: string; replace: string }[];
  };
};

const key = "lyssna.syllables.en.v1";
function pattern({ source, flags }: Pattern) {
  if (typeof source !== "string" || !source || source.length > 2048 || typeof flags !== "string" || !/^[iu]*$/.test(flags))
    throw new Error("Invalid syllable pattern");
  return new RegExp(source, flags);
}

function compile(guide: Guide, etag?: string) {
  const { rules, dictionary, version, speech, count } = guide;
  // Guides cached before these fields shipped use the original limits.
  const { ing_shift_ms = 50, alignment_tolerance_chars = 1 } = rules;
  if (guide.format !== 1 || guide.language !== "en" || !version || typeof version !== "string" ||
      speech.engine !== "compromise-speech" || speech.version !== "0.2.0" ||
      ![ing_shift_ms, alignment_tolerance_chars].every(n => Number.isSafeInteger(n) && n >= 0) ||
      ![rules.min_piece_ms, rules.min_split_ms, rules.initials_max_letters].every(n => Number.isSafeInteger(n) && n > 0) ||
      !Number.isFinite(rules.hyphen_bonus) || !Array.isArray(rules.fallbacks) ||
      !rules.fallbacks.every(f => typeof f.suffix === "string" && f.suffix && typeof f.replace === "string") ||
      !count || typeof dictionary !== "object" || Array.isArray(dictionary) || Object.keys(dictionary).length !== count)
    throw new Error("Unsupported syllable guide");
  // Other extensions can add enumerable Object.prototype keys, which for...in would visit.
  for (const [word, value] of Object.entries(dictionary)) {
    if (Number.isInteger(value) && typeof value === "number" && value >= 0 && value < word.length) continue;
    if (!Array.isArray(value) || !value.length || !value.every(n => Number.isInteger(n) && n > 0) ||
        value.reduce((a, b) => a + b, 0) >= word.length) throw new Error("Invalid syllable entry");
  }
  Object.setPrototypeOf(dictionary, null);
  return { version, etag, dictionary, ...rules, ing_shift_ms, alignment_tolerance_chars,
    single_sound: pattern(rules.single_sound),
    consonant_initials: pattern(rules.consonant_initials), not_initials: pattern(rules.not_initials),
    ing_suffix: pattern(rules.ing_suffix) };
}

// Use the local timing heuristics while waiting for the first API guide.
function fallback(): ReturnType<typeof compile> {
  return {
    version: "", etag: undefined, dictionary: Object.create(null),
    single_sound: /(?!)/, consonant_initials: /^[B-DF-HJ-NP-TV-XZ]{2,6}$/, not_initials: /(?!)/,
    initials_max_letters: 8, fallbacks: [], ing_suffix: /^in(?:gs?|['’])\p{P}*$/iu,
    min_piece_ms: 120, min_split_ms: 240, hyphen_bonus: 2, ing_shift_ms: 50, alignment_tolerance_chars: 1,
  };
}

export const { get: syllableGuide, observe: observeSyllables, subscribe: subscribeSyllables } =
  cachedGuide(key, fallback, compile);
