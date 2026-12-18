// Offline snapshot of the API's format 1 guide (lyssna-lyrics-api 0b0e2d8).
// Dictionary derived from amll-dev/amll-editor via spicylyrics/ttml-tool (AGPL-3.0).
// Make corrections on the API. The snapshot only bootstraps an empty cache.
import bootstrap from "./syllable-guide.en.json?raw";

type Pattern = { source: string; flags: string };
type Guide = {
  format: number; language: string; version: string; count: number;
  speech: { engine: string; version: string };
  dictionary: Record<string, number | number[]>;
  rules: {
    single_sound: Pattern; consonant_initials: Pattern; not_initials: Pattern; ing_suffix: Pattern;
    initials_max_letters: number; min_piece_ms: number; min_split_ms: number; hyphen_bonus: number;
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
  if (guide.format !== 1 || guide.language !== "en" || !version || typeof version !== "string" ||
      speech.engine !== "compromise-speech" || speech.version !== "0.2.0" ||
      ![rules.min_piece_ms, rules.min_split_ms, rules.initials_max_letters].every(n => Number.isSafeInteger(n) && n > 0) ||
      !Number.isFinite(rules.hyphen_bonus) || !Array.isArray(rules.fallbacks) ||
      !rules.fallbacks.every(f => typeof f.suffix === "string" && f.suffix && typeof f.replace === "string") ||
      !count || typeof dictionary !== "object" || Array.isArray(dictionary) || Object.keys(dictionary).length !== count)
    throw new Error("Unsupported syllable guide");
  for (const word in dictionary) {
    const value = dictionary[word];
    if (Number.isInteger(value) && typeof value === "number" && value >= 0 && value < word.length) continue;
    if (!Array.isArray(value) || !value.length || !value.every(n => Number.isInteger(n) && n > 0) ||
        value.reduce((a, b) => a + b, 0) >= word.length) throw new Error("Invalid syllable entry");
  }
  Object.setPrototypeOf(dictionary, null);
  return { version, etag, dictionary, ...rules, single_sound: pattern(rules.single_sound),
    consonant_initials: pattern(rules.consonant_initials), not_initials: pattern(rules.not_initials),
    ing_suffix: pattern(rules.ing_suffix) };
}

let active: ReturnType<typeof compile> | undefined;
export function syllableGuide() {
  if (!active) {
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const { guide, etag } = JSON.parse(saved);
        active = compile(guide, etag);
      }
    } catch { /* Storage unavailable or incompatible. */ }
    active ??= compile(JSON.parse(bootstrap));
  }
  return active;
}

let wanted: string | undefined;
let pending = false;
let retryAt = 0;

// Called only on API responses. Never schedule work from the splitting hot path.
export function observeSyllables(version: string | null, request: (etag?: string) => Promise<Response | undefined>) {
  if (!version) return;
  wanted = version;
  if (pending || Date.now() < retryAt || syllableGuide().version === version) return;
  pending = true;
  void request(syllableGuide().etag).then(async response => {
    if (!response?.ok) return; // Includes 304. Keep the last usable guide.
    const guide: Guide = await response.json();
    if (wanted !== version && guide.version !== wanted) return;
    const etag = response.headers.get("ETag") ?? undefined;
    active = compile(guide, etag);
    try { localStorage.setItem(key, JSON.stringify({ guide, etag })); } catch { /* Session only. */ }
  }).catch(() => {}).finally(() => {
    pending = false;
    retryAt = syllableGuide().version === wanted ? 0 : Date.now() + 60_000;
    if (wanted && wanted !== version && wanted !== syllableGuide().version) {
      retryAt = 0;
      observeSyllables(wanted, request);
    }
  });
}
