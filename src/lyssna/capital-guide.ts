import { cachedGuide } from "../cached-guide";

type Guide = {
  format: number; language: string; version: string; count: number;
  terms: Record<string, string>; ambiguous: Record<string, string>;
  rules: {
    token: { source: string; flags: string }; normalize: string;
    apostrophes: string; possessives: string[]; max_words: number;
  };
};

function compile(guide: Guide, etag?: string) {
  const { version, terms, ambiguous, rules } = guide;
  const { token, normalize, apostrophes, possessives, max_words } = rules;
  if (guide.format !== 1 || guide.language !== "en" || typeof version !== "string" || !version ||
      normalize !== "NFC" || typeof token.source !== "string" || !token.source || token.source.length > 2048 ||
      token.flags !== "u" || typeof apostrophes !== "string" || !Number.isInteger(max_words) ||
      max_words < 1 || max_words > 32 || !Array.isArray(possessives) ||
      !possessives.every(s => typeof s === "string" && s.length > 0) ||
      !guide.count || Object.keys(terms).length + Object.keys(ambiguous).length !== guide.count)
    throw new Error("Unsupported capitalization guide");
  for (const map of [terms, ambiguous]) {
    if (typeof map !== "object" || Array.isArray(map) || !Object.values(map).every(v => typeof v === "string" && v))
      throw new Error("Invalid capitalization entries");
    Object.setPrototypeOf(map, null);
  }
  const pattern = new RegExp(token.source, token.flags + "g");
  const fold = (text: string) => text.normalize(normalize).toLowerCase()
    .replace(/./gu, ch => apostrophes.includes(ch) ? "'" : ch);
  return { version, etag, terms, ambiguous, pattern, fold, apostrophes, possessives, maxWords: max_words };
}

function fallback(): ReturnType<typeof compile> {
  return {
    version: "", etag: undefined, terms: Object.create(null), ambiguous: Object.create(null),
    pattern: /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu, fold: text => text.toLowerCase(),
    apostrophes: "'’", possessives: [], maxWords: 1,
  };
}

export const { get: capitalGuide, observe: observeCapitals, subscribe: subscribeCapitals } =
  cachedGuide("lyssna.capitals.en.v1", fallback, compile);
