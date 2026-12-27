import { readLocalJson } from "../local-storage";
import { graphemeSegments } from "../segmentation";
// English syllable splitting reimplemented from spicylyrics/ttml-tool
// (AGPL-3.0): its dictionary, a speech-based fallback, and remembered splits.
import findCuts from "../../vendor/compromise-speech/index.js";
import { syllableGuide } from "./syllable-guide";

const speechOffsets = new Map<string, number[]>();
const EDGE = /^[\p{P}\p{S}]$/u;

// String indexes already count code points when there are no surrogate pairs.
function characters(text: string) {
  return /[\uD800-\uDBFF]/.test(text) ? Array.from(text) : text;
}

function span(chars: string | string[], start: number, end?: number) {
  return typeof chars === "string" ? chars.slice(start, end) : chars.slice(start, end).join("");
}

function core(text: string) {
  const chars = characters(text);
  let start = 0;
  let end = chars.length;
  while (start < end && EDGE.test(chars[start])) start++;
  while (end > start && EDGE.test(chars[end - 1])) end--;
  return { chars, start, end, word: span(chars, start, end) };
}

/** Character offsets inside `text` where its syllables meet. */
function boundariesFromParts(parts: string[]): number[] {
  const out: number[] = [];
  let at = 0;
  for (let i = 0; i + 1 < parts.length; i++) {
    const part = parts[i];
    at += characters(part).length;
    out.push(at);
  }
  return out;
}

// Only letters and apostrophes reach this fallback. Keep edge punctuation
// outside rule matching, then map the UTF-16 cuts back onto the original.
function speechSplit(word: string): string[] {
  const lower = word.toLowerCase().replace(/[’']+$/, "");
  const prefix = /^[’']+/.exec(lower)?.[0].length ?? 0;
  const cuts = findCuts(lower.slice(prefix));
  if (!cuts.length) return [word];
  const merged: string[] = [];
  let start = 0;
  for (let i = 0; i <= cuts.length; i++) {
    const offset = i === cuts.length ? word.length : cuts[i] + prefix;
    const move = offset < word.length && /[’']/.test(word[offset - 1]);
    const end = move ? offset - 1 : offset;
    const part = word.slice(start, end);
    start = end;
    if (!part) continue;
    if (/^[’'](?:s|re|ve|ll|d|m|t)$/i.test(part) && merged.length)
      merged[merged.length - 1] += part;
    else merged.push(part);
  }
  return merged;
}

// Only normalize shared dictionary keys. Apply the cuts to the original lyrics.
export const normalizeApostrophes = (word: string) => word.replace(/[\u2018\u2019]/g, "'");

function dictionaryCuts(word: string): number[] | null {
  const key = normalizeApostrophes(word.toLowerCase());
  const { dictionary, single_sound, fallbacks } = syllableGuide();
  if (single_sound.test(key)) return [];
  let entry = dictionary[key];
  if (entry === undefined) {
    for (const { suffix, replace } of fallbacks) {
      if (!key.endsWith(suffix)) continue;
      entry = dictionary[key.slice(0, -suffix.length) + replace];
      if (entry !== undefined) break;
    }
  }
  if (entry === undefined) return null;
  const size = characters(word).length;
  if (typeof entry === "number") return entry > 0 && entry < size ? [entry] : [];
  const cuts: number[] = [];
  let offset = 0;
  for (const length of entry) {
    if (length <= 0 || offset + length >= size) break;
    offset += length;
    cuts.push(offset);
  }
  return cuts;
}

export type LearnedSplits = Record<string, number[]>;
export const SPLITS_KEY = "lyssna.ttml-splits";

export function readLearnedSplits(): LearnedSplits {
  try {
    return readLocalJson(SPLITS_KEY, {}) ?? {};
  } catch {
    return {};
  }
}

// ASCII is already NFC. Normalize before case conversion for every other token.
const normalizedKey = (word: string) => (/[^\x00-\x7f]/.test(word) ? word.normalize("NFC") : word).toLowerCase();
export const learnedKey = (text: string) => normalizedKey(core(text).word);

// Speech guesses are weaker than saved or dictionary splits. Only take
// consonants back onto a vowel-led syllable when the suggested beats agree.
function speechCorrection(text: string, word: string, start: number, parts: string[]) {
  if (!/^[a-z]+$/i.test(word)) return;
  const current = boundariesFromParts(parts);
  const vowel = (at: number) => /^[aeiou]$/i.test(word.charAt(at - start));
  if (!current.some(vowel)) return;
  const suggested = syllableSplit(word).map(at => start + at);
  if (suggested.length !== current.length) return;
  let improved = false;
  for (const [i, at] of current.entries()) {
    const next = suggested[i];
    if (next === at) continue;
    if (!vowel(at) || next >= at || !/^[b-df-hj-np-tv-xz]+$/i.test(word.slice(next - start, at - start))) return;
    improved = true;
  }
  if (improved) return cutAt(text, suggested);
}

/** Keep existing beats except for single-sound ad-libs. A missing rule
 * permits the editor's legacy -ing fix. */
export function correctedSplit(parts: string[], learned: LearnedSplits, text = parts.join("")): string[] | undefined {
  const { word, start, end } = core(text);
  const saved = learned[normalizedKey(word)];
  if (!Array.isArray(saved) && syllableGuide().single_sound.test(word)) return [text];
  const rule = Array.isArray(saved) ? saved : dictionaryCuts(word);
  if (!Array.isArray(rule)) return speechCorrection(text, word, start, parts);
  if (rule.some((at, i) => !Number.isInteger(at) || at <= (rule[i - 1] ?? 0) || at >= end - start)) return parts;
  const cuts = rule.map(at => start + at);
  return recutSplit(parts, cuts);
}

function orderedCuts(cuts: number[]) {
  for (let i = 0; i < cuts.length; i++) {
    if (!Number.isFinite(cuts[i]) || (i > 0 && cuts[i] <= cuts[i - 1])) return false;
  }
  return true;
}

function includesBoundaries(cuts: number[], current: number[]) {
  let first = 0;
  for (const at of current) {
    const found = cuts.indexOf(at, first);
    if (found >= 0) first = found;
    // Manually saved cuts can be out of order.
    else if (!first || !cuts.includes(at)) return false;
  }
  return true;
}

/** Align an existing performance to suggested cuts without inventing beats. */
export function recutSplit(parts: string[], cuts: number[]): string[] {
  if (cuts.length < parts.length - 1) return parts;
  const current = boundariesFromParts(parts);
  if (includesBoundaries(cuts, current)) return parts;
  if (cuts.length === current.length) return cutAt(parts.join(""), cuts);

  // Accept a subset only when every beat has a unique nearest cut, in order.
  // For ordered cuts the next search can start at the previous best match.
  const ordered = orderedCuts(cuts);
  const result: number[] = [];
  let first = 0;
  for (const at of current) {
    let nearest = cuts[first];
    let best = Math.abs(nearest - at);
    if (Number.isNaN(best)) return parts;
    for (let j = first + 1; j < cuts.length; j++) {
      const distance = Math.abs(cuts[j] - at);
      if (distance < best) {
        best = distance;
        nearest = cuts[j];
        if (ordered) first = j;
      } else if (distance === best) nearest = 0;
      else if (ordered) break;
      else if (Number.isNaN(distance)) return parts;
    }
    if (nearest <= (result.at(-1) ?? 0)) return parts;
    result.push(nearest);
  }
  return cutAt(parts.join(""), result);
}

type Timing = { start?: number; end?: number };

export function correctIng(previous: Timing & { text: string }, suffix: Timing & { text: string }) {
  if (!syllableGuide().ing_suffix.test(suffix.text)) return;

  // Y at the end of an English stem usually carries the vowel sound.
  const consonant = /[b-df-hj-np-tv-xz]$/i.exec(previous.text)?.[0];
  const stem = previous.text.slice(0, -1);
  if (!consonant || !/[\p{L}\p{N}]/u.test(stem)) return;

  // Move both existing edges by the same amount, keeping the preceding syllable timed.
  const earliest = Math.max(0, (previous.start ?? -1) + 1);
  const firstEdge = Math.min(previous.end ?? Infinity, suffix.start ?? Infinity);
  const shift = Math.max(0, Math.min(syllableGuide().ing_shift_ms, firstEdge - earliest));
  return { stem, shift, consonant };
}

function pieceLimit(timing?: Timing) {
  if (timing?.start === undefined || timing.end === undefined) return Infinity;
  const duration = timing.end - timing.start;
  const guide = syllableGuide();
  return duration < guide.min_split_ms ? 1 : Math.floor(duration / guide.min_piece_ms);
}

/** Choose existing boundaries near evenly spaced positions, ignoring
 * surrounding punctuation and reserving enough cuts for later pieces. */
export function fitSplitToTiming(text: string, offsets: number[], timing: Timing) {
  const pieces = pieceLimit(timing);
  if (pieces < 2) return [];
  if (pieces > offsets.length) return offsets;
  const { start, end, chars } = core(text);
  const kept: number[] = [];
  const bonus = syllableGuide().hyphen_bonus;
  let next = 0;
  for (let i = 1; i < pieces; i++) {
    const target = start + (end - start) * i / pieces;
    const limit = offsets.length - (pieces - i);
    let best = next;
    let score = Infinity;
    for (let j = next; j <= limit; j++) {
      const at = offsets[j];
      const distance = Math.abs(at - target) - (chars[at - 1] === "-" ? bonus : 0);
      if (distance < score) {
        best = j;
        score = distance;
      }
    }
    kept.push(offsets[best]);
    next = best + 1;
  }
  return kept;
}

export type SplitSuggestion = { cuts: number[]; custom: boolean };
type Suggestions = Map<string, SplitSuggestion>;

// Keep the learned status with the offsets. An empty custom rule
// protects an unsplit word even when there are no cuts to apply.
export function splitSuggestion(text: string, learned: LearnedSplits, saved?: Suggestions): SplitSuggestion {
  const existing = saved?.get(text);
  if (existing) return existing;
  const { start, end, word } = core(text);
  const remembered = learned[normalizedKey(word)];
  const custom = Array.isArray(remembered);
  const inner = !word ? [] : custom
    ? remembered.filter(at => at > 0 && at < end - start)
    : HYPHENATED.test(word) ? hyphenSplit(word) : syllableSplit(word);
  const suggestion = { cuts: inner.map(at => at + start), custom };
  // Reuse offsets within one edit. Bound the working set on large
  // imports with many different words. Each unit still fits its own timing.
  if (saved && saved.size < 512) saved.set(text, suggestion);
  return suggestion;
}

/** Split offsets for `text`, counted in characters of the whole token. */
export function suggestSplit(text: string, learned: LearnedSplits, timing?: Timing, saved?: Suggestions): number[] {
  if (pieceLimit(timing) < 2) return [];
  const { cuts } = splitSuggestion(text, learned, saved);
  return timing ? fitSplitToTiming(text, cuts, timing) : cuts;
}

/** Assign whole-word syllables to existing beats before subdividing each beat.
 * Keep the original timing when a letter moves across a beat boundary. */
export function refineBeats(parts: string[], cuts: number[], timing: Timing[]): string[][] | undefined {
  if (cuts.length < parts.length - 1) return;
  const current = boundariesFromParts(parts);
  if (cuts.length === current.length)
    return current.every((edge, i) => edge === cuts[i]) ? parts.map(part => [part]) : undefined;
  // Reserve at least one syllable for each later beat. In Revolution/ar/ies
  // the first edge is equally near tio and na, but na needs its own beat.
  const edges: number[] = [];
  const tolerance = syllableGuide().alignment_tolerance_chars;
  let next = 0;
  for (const [i, edge] of current.entries()) {
    const limit = cuts.length - (current.length - i);
    while (next < limit && Math.abs(cuts[next + 1] - edge) < Math.abs(cuts[next] - edge)) next++;
    if (Math.abs(cuts[next] - edge) > tolerance) return;
    edges.push(cuts[next++]);
  }
  const aligned = cutAt(parts.join(""), edges);
  const ordered = orderedCuts(cuts);
  let cursor = 0;
  let changed = false;
  const result: string[][] = [];
  for (let i = 0; i < aligned.length; i++) {
    const text = aligned[i];
    const start = edges[i - 1] ?? 0;
    const end = edges[i] ?? Infinity;
    const inner: number[] = [];
    if (!ordered) cursor = 0;
    while (cursor < cuts.length) {
      const at = cuts[cursor];
      if (ordered && at >= end) break;
      if (at > start && at < end) inner.push(at - start);
      cursor++;
    }
    const group = cutAt(text, fitSplitToTiming(text, inner, timing[i]));
    if (group.length > 1) changed = true;
    result.push(group);
  }
  return changed ? result : undefined;
}

const HYPHENATED = /^[\p{L}\d’']+(?:-[\p{L}\d’']+)+$/u;

// Keep punctuation and plural endings with the preceding letter (O./G.'s).
// Capitals alone are ambiguous in lyrics, so only infer undotted initials
// for consonant clusters. Use the dictionary for OG, VIP, DNA, etc.
function initialCuts(word: string): number[] | undefined {
  const base = !word.endsWith("s") && !word.endsWith("S") ? word : word.replace(/(?:\.?['’][sS]|(?<=[A-Z\d])s)$/, "");
  if (/^[a-z](?:\.[a-z])+$/i.test(base))
    return Array.from({ length: (base.length - 1) / 2 }, (_, i) => 2 * (i + 1));

  if (!/^[a-z\d]+$/i.test(base)) return;
  const letters = base.replace(/\d+/g, "");
  const guide = syllableGuide();
  if (!letters.length || letters.length > guide.initials_max_letters) return;
  if (letters.length > 1) {
    // syllableSplit already missed the full word. Only a different
    // spelling after stripping digits or endings needs another lookup.
    const known = letters === word ? null : dictionaryCuts(letters);
    if (known) {
      if (known.length + 1 !== letters.length) return;
    } else if (!guide.consonant_initials.test(letters) || guide.not_initials.test(letters)) {
      return;
    }
  }
  // One number group per beat, e.g. 24/K, M/P/3 and B/2/B.
  return boundariesFromParts(base.match(/\d+|[a-z]/gi) ?? []);
}

function syllableSplit(word: string) {
  if (!/[a-z]/i.test(word)) return [];
  const known = dictionaryCuts(word);
  if (known) return known;
  if (/[A-Z\d.]/.test(word)) {
    const initials = initialCuts(word);
    if (initials) return initials;
  }
  if (!/^[\p{L}’']+$/u.test(word)) return [];
  // Cache only the speech fallback. Guide updates and learned cuts always
  // take precedence, and callers map these offsets to the original text.
  const saved = speechOffsets.get(word);
  if (saved) return saved;
  const offsets = boundariesFromParts(speechSplit(word));
  if (word.length <= 64) {
    if (speechOffsets.size >= 1024) speechOffsets.clear();
    speechOffsets.set(word, offsets);
  }
  return offsets;
}

/** After each hyphen, then within each part, so "twen-ty-one" falls out. */
function hyphenSplit(word: string) {
  const out: number[] = [];
  let at = 0;
  for (const part of word.split("-")) {
    if (at) out.push(at);
    out.push(...syllableSplit(part).map((inside) => inside + at));
    at += characters(part).length + 1;
  }
  return out;
}

/**
 * Split repeated sounds such as "Ooh-ooh-ooh" and "Woah-oh-oh" at their
 * hyphens, keeping each hyphen on the preceding syllable.
 */
export function repeatedPieces(text: string): string[] {
  if (!text.includes("-")) return [text];
  const { chars, start, end, word } = core(text);
  if (!HYPHENATED.test(word)) return [text];
  const parts = word.split("-");
  const sound = parts[1].toLowerCase();
  // The first syllable may differ only when the ending repeats.
  if (parts.length === 2 && parts[0].toLowerCase() !== sound) return [text];
  for (let i = 2; i < parts.length; i++) {
    if (parts[i].toLowerCase() !== sound) return [text];
  }
  for (let i = 0; i < parts.length - 1; i++) parts[i] += "-";
  parts[0] = span(chars, 0, start) + parts[0];
  parts[parts.length - 1] += span(chars, end);
  return parts;
}

/** `text` cut at the given character offsets. */
export function cutAt(text: string, offsets: number[]): string[] {
  if (!offsets.length) return [text];
  const chars = characters(text);
  // Suggested cuts are already ordered. Only sort a copy for unordered input.
  let cuts = offsets;
  for (let i = 1; i < cuts.length; i++) {
    if (!(cuts[i] >= cuts[i - 1])) {
      cuts = offsets.filter(at => at > 0 && at < chars.length).sort((a, b) => a - b);
      break;
    }
  }
  const parts: string[] = [];
  let start = 0;
  for (const end of cuts) {
    if (end > start && end < chars.length) {
      parts.push(span(chars, start, end));
      start = end;
    }
  }
  parts.push(span(chars, start));
  return parts;
}

/** Offsets relative to the word core, so "Hello?" and "hello" share a rule. */
export function learnFrom(text: string, offsets: number[]) {
  const { start, end, word } = core(text);
  return {
    key: normalizedKey(word),
    offsets: offsets
      .map((at) => at - start)
      .filter((at) => at > 0 && at < end - start)
      .sort((a, b) => a - b),
  };
}

// As in amll-ttml-tool's segmentation (GPL-3.0): Latin, Cyrillic and Greek
// stay whole words; Han, kana and Hangul split per character, and so does
// every other script. Lyssna splits by grapheme so Thai and Indic marks stay
// on their letter, keeps small kana and ー with their mora, and leans
// punctuation on its neighbour. Cursive scripts stay whole: split letters
// would render in their isolated forms.
const RUN_CHARS = String.raw`\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\d`;
const WORDLIKE = new RegExp("[" + RUN_CHARS + "]", "u");
const SIMPLE_CHARS = RUN_CHARS + String.raw`\p{M}.,!?;:'’"`;
const SINGLE_RUN = new RegExp("^[" + SIMPLE_CHARS + "-]+$", "u");
// Exclude hyphens here. They can trigger repetition splits or join two words.
export const plainDraftWords = new RegExp("^[" + SIMPLE_CHARS + "\\s]+$", "u");
// These BMP letters stand alone unless small kana or a length mark
// continue the preceding unit. Keep combining marks and punctuation
// on the full grapheme path.
const SIMPLE_LETTERS = /^[\u05d0-\u05ea\u3041-\u3096\u30a1-\u30fa\u30fc\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uff66-\uff9d]+$/;
const LETTER = /[\p{L}\p{N}]/u;
const MORA_TAIL = "[ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰ-ㇿーｧ-ｯｰ]";
const MORA_PIECES = new RegExp(`.${MORA_TAIL}*`, "g");
const IS_MORA_TAIL = new RegExp(`^${MORA_TAIL}$`, "u");
const OPENING = /^[([{<「『（【《〈〔｢“‘«‹¿¡]$/u;

export function symbolPieces(text: string, splits?: Map<string, string[]>): string[] {
  // These scripts stay in a single run. The listed punctuation can
  // only attach to that run, never start a second one.
  if (text.length <= 1 || SINGLE_RUN.test(text)) return [text];
  if (SIMPLE_LETTERS.test(text)) return text.match(MORA_PIECES)!;
  // Only remember expensive Intl results. Simple scripts can be scanned
  // directly without keeping an entry for every unique word.
  if (splits?.size) {
    const cached = splits.get(text);
    if (cached) return cached;
  }
  const pieces: string[] = [];
  let run = "";
  let carry = "";
  const flush = () => {
    if (run) pieces.push(carry + run);
    else if (carry) pieces.push(carry);
    run = "";
    carry = "";
  };
  const segments = graphemeSegments(text);
  for (const item of segments) {
    const segment = typeof item === "string" ? item : item.segment;
    if (!LETTER.test(segment)) {
      if (OPENING.test(segment)) {
        if (run) flush();
        carry += segment;
      } else if (run) run += segment;
      else if (pieces.length) pieces[pieces.length - 1] += segment;
      else carry += segment;
    } else if (WORDLIKE.test(segment)) {
      run += segment;
    } else if (IS_MORA_TAIL.test(segment) && (run || pieces.length)) {
      if (run) run += segment;
      else pieces[pieces.length - 1] += segment;
    } else {
      if (run) flush();
      pieces.push(carry + segment);
      carry = "";
    }
  }
  flush();
  if (typeof segments !== "string") splits?.set(text, pieces);
  return pieces;
}
