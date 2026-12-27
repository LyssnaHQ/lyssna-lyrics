import { isString } from "../value-types";
import { cachedGuide } from "../cached-guide";

type Guide = {
  format: number; language: string; version: string; count: number;
  terms: Record<string, string>; ambiguous: Record<string, string>;
  rules: {
    token: { source: string; flags: string }; normalize: string;
    apostrophes: string; possessives: string[]; max_words: number;
  };
};

// One bit per possible 16-bit hash, including prefixes before spaces
// inside custom tokens. Collisions only cause an extra dictionary lookup.
function prefixHash(text: string, record?: Uint32Array) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (record && code === 32) record[hash >>> 5] |= 1 << (hash & 31);
    hash = (hash * 31 + code) & 0xffff;
  }
  return hash;
}

function compile(guide: Guide, etag?: string) {
  const { version, terms, ambiguous, rules } = guide;
  const { token, normalize, apostrophes, possessives, max_words } = rules;
  if (guide.format !== 1 || guide.language !== "en" || !isString(version) || !version ||
      normalize !== "NFC" || !isString(token.source) || !token.source || token.source.length > 2048 ||
      token.flags !== "u" || !isString(apostrophes) || !Number.isInteger(max_words) ||
      max_words < 1 || max_words > 32 || !Array.isArray(possessives) ||
      !possessives.every(s => isString(s) && s.length > 0) ||
      !guide.count)
    throw new Error("Unsupported capitalization guide");
  // Index possible phrase prefixes while validating dictionary entries.
  const prefixes = new Uint32Array(max_words > 1 ? 2048 : 0);
  function mayContinue(key: string) {
    const hash = prefixHash(key);
    return (prefixes[hash >>> 5] & (1 << (hash & 31))) !== 0;
  }
  let count = 0;
  for (const map of [terms, ambiguous]) {
    if (!map || typeof map !== "object" || Array.isArray(map)) throw new Error("Invalid capitalization entries");
    Object.setPrototypeOf(map, null);
    for (const key in map) {
      if (!isString(map[key]) || !map[key]) throw new Error("Invalid capitalization entries");
      count++;
      if (max_words > 1 && key.includes(" ")) prefixHash(key, prefixes);
    }
  }
  if (count !== guide.count) throw new Error("Unsupported capitalization guide");
  const pattern = new RegExp(token.source, token.flags + "g");
  function fold(text: string) {
    const folded = text.normalize(normalize).toLowerCase();
    for (const ch of folded) {
      if (ch !== "'" && apostrophes.includes(ch))
        return folded.replace(/./gu, c => apostrophes.includes(c) ? "'" : c);
    }
    return folded;
  }
  return { version, etag, terms, ambiguous, mayContinue, pattern, fold, apostrophes, possessives, maxWords: max_words };
}

function fallback(): ReturnType<typeof compile> {
  return {
    version: "", etag: undefined, terms: Object.create(null), ambiguous: Object.create(null),
    mayContinue: () => false, pattern: /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu, fold: text => text.toLowerCase(),
    apostrophes: "'’", possessives: [], maxWords: 1,
  };
}

export const { get: capitalGuide, observe: observeCapitals, subscribe: subscribeCapitals } =
  cachedGuide("lyssna.capitals.en.v1", fallback, compile);
