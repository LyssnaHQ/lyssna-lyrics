import { graphemeSegments } from "../segmentation";
import { syllableGuide } from "./syllable-guide";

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

// Match the shared dictionary without changing how the lyric is displayed.
export function dictionaryToken(text: string) {
  const { word, start, end } = core(text);
  return { key: word.toLowerCase().replace(/[\u2018\u2019]/g, "'"), start, end };
}

// Dictionary format adapted from spicylyrics/ttml-tool (AGPL-3.0).
// The API encodes the length of each piece except the last. A missing
// entry or a zero means there are no suggested boundaries for this word.
function dictionaryCuts(text: string): number[] {
  if (text.length < 2) return [];
  const { key, start, end } = dictionaryToken(text);
  const entry = syllableGuide().dictionary[key];
  if (!entry) return [];
  if (typeof entry === "number") return start + entry < end ? [start + entry] : [];
  const cuts: number[] = [];
  let offset = start;
  for (const length of entry) {
    offset += length;
    if (offset >= end) return [];
    cuts.push(offset);
  }
  return cuts;
}

/** Align an existing performance to suggested cuts without inventing beats. */
export function recutSplit(parts: string[], cuts: number[]): string[] {
  if (cuts.length < parts.length - 1) return parts;
  const current = boundariesFromParts(parts);
  if (current.every(at => cuts.includes(at))) return parts;
  if (cuts.length === current.length) return cutAt(parts.join(""), cuts);

  // Accept a subset only when every beat has a unique nearest cut, in order.
  const result: number[] = [];
  let first = 0;
  for (const at of current) {
    let nearest = cuts[first];
    let best = Math.abs(nearest - at);
    for (let j = first + 1; j < cuts.length; j++) {
      const distance = Math.abs(cuts[j] - at);
      if (distance < best) {
        best = distance;
        nearest = cuts[j];
        first = j;
      } else if (distance === best) nearest = 0;
      else break;
    }
    if (nearest <= (result.at(-1) ?? 0)) return parts;
    result.push(nearest);
  }
  return cutAt(parts.join(""), result);
}

type Timing = { start?: number; end?: number };

function pieceLimit(timing?: Timing) {
  if (timing?.start === undefined || timing.end === undefined) return Infinity;
  const duration = timing.end - timing.start;
  const guide = syllableGuide();
  return duration < guide.min_split_ms ? 1 : Math.floor(duration / guide.min_piece_ms);
}

/** Choose existing boundaries near evenly spaced positions, ignoring
 * surrounding punctuation and reserving enough cuts for later pieces. */
export function fitSplitToTiming(text: string, offsets: number[], timing: Timing) {
  if (!offsets.length) return offsets;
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

/** Reuse dictionary offsets within a single edit, fitting each occurrence to its timing. */
export function suggestSplit(text: string, timing?: Timing, cache?: Map<string, number[]>): number[] {
  if (timing && pieceLimit(timing) < 2) return [];
  let cuts = cache?.get(text);
  if (!cuts) {
    cuts = dictionaryCuts(text);
    if (cache && cache.size < 512) cache.set(text, cuts);
  }
  return timing ? fitSplitToTiming(text, cuts, timing) : cuts;
}

/** Assign whole-word syllables to existing beats before subdividing each beat.
 * Keep the original timing when a letter moves across a beat boundary. */
export function refineBeats(parts: string[], cuts: number[], timing: Timing[]): string[][] | undefined {
  if (cuts.length < parts.length) return;
  const current = boundariesFromParts(parts);
  // Reserve at least one syllable for each later beat.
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
  let cursor = 0;
  let changed = false;
  const result: string[][] = [];
  for (let i = 0; i < aligned.length; i++) {
    const text = aligned[i];
    const start = edges[i - 1] ?? 0;
    const end = edges[i] ?? Infinity;
    const inner: number[] = [];
    while (cursor < cuts.length) {
      const at = cuts[cursor];
      if (at >= end) break;
      if (at > start) inner.push(at - start);
      cursor++;
    }
    const group = cutAt(text, fitSplitToTiming(text, inner, timing[i]));
    if (group.length > 1) changed = true;
    result.push(group);
  }
  return changed ? result : undefined;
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

// As in amll-ttml-tool's segmentation (GPL-3.0): Latin, Cyrillic and Greek
// stay whole words; Han, kana and Hangul split per character, and so does
// every other script. Lyssna splits by grapheme so Thai and Indic marks stay
// on their letter, keeps small kana and ー with their mora, and leans
// punctuation on its neighbour. Cursive scripts stay whole: split letters
// would render in their isolated forms.
const RUN_CHARS = String.raw`\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\d`;
const WORDLIKE = new RegExp("[" + RUN_CHARS + "]", "u");
const SIMPLE_CHARS = RUN_CHARS + "\\p{M}.,!?;:'’\"";
const SINGLE_RUN = new RegExp("^[" + SIMPLE_CHARS + "-]+$", "u");
// A trailing hyphen can join two words.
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
