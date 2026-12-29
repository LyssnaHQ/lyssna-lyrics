import type { Line, Word } from "./lyssna/types";
import { collapseWhitespace } from "./whitespace";
import { cumulativeWeights, splitWords, type WeightedWords, type WordUnit } from "./word-segmentation";

// Timing stays in seconds until displayLyrics returns the playback lines.
export type TimedSyllable = WordUnit & {
  start: number;
  end: number;
  romanization?: string;
  estimated?: boolean;
  sung_by?: Word["sung_by"];
};

export type TimedVocal = {
  start: number;
  end: number;
  syllables: TimedSyllable[];
  translation?: string;
  original?: Line;
};

export type TimedGroup = {
  opposite: boolean;
  backgroundOnly?: boolean;
  lead: TimedVocal;
  background?: TimedVocal[];
};

function capitalizeLeadingLetter(text: string) {
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const upper = char.toUpperCase();
    const lower = char.toLowerCase();
    if (lower === upper) continue;
    if (char === lower) return text.slice(0, i) + upper + text.slice(i + 1);
    if (char === upper) break;
  }
  return text;
}

export function capitalizeFirstGeneratedWord(words: TimedSyllable[]) {
  const first = words[0];
  if (!first) return;
  first.text = capitalizeLeadingLetter(first.text);
  if (first.romanization) first.romanization = capitalizeLeadingLetter(first.romanization);
}

export function distributeRanges<T extends { text: string }>(
  parts: T[],
  startTime: number,
  endTime: number,
  emit: (part: T, index: number, start: number, end: number) => void,
  weights?: number[]
) {
  if (!parts.length) return;
  const start = Number.isFinite(startTime) ? startTime : 0;
  const end = Number.isFinite(endTime) ? Math.max(start, endTime) : start;
  if (parts.length === 1) return emit(parts[0], 0, start, end);

  // Keep cumulative weights only. The last part ends exactly at the supplied time.
  weights ??= cumulativeWeights(parts);
  const total = weights[weights.length - 1];
  const duration = end - start;
  let cursor = start;
  for (let i = 0; i < parts.length; i++) {
    const next = i === parts.length - 1 || duration <= 0 ? end : start + (duration * weights[i]) / total;
    emit(parts[i], i, cursor, next);
    cursor = next;
  }
}

export function assignTransliteration(words: TimedSyllable[], reading: string | undefined, weights?: number[]) {
  if (!words.length || !reading) return;
  const text = collapseWhitespace(reading);
  // A single word keeps the whole reading, except that the splitter
  // can remove leading or repeated hyphens from a single token.
  if (words.length === 1) {
    const parts = text.includes("-") && !text.includes(" ") ? splitWords(text) : undefined;
    words[0].romanization = parts?.length === 1 ? parts[0].text : text;
    return;
  }

  // There cannot be more parts than UTF-16 code units. With no extra
  // characters, each word gets the next unit or an empty string.
  const extra = text.length - words.length;
  if (extra <= 0) {
    for (let i = 0; i < words.length; i++) words[i].romanization = text.charAt(i).trim();
    return;
  }

  const parts = splitWords(text);
  if (parts.length === words.length) {
    for (let i = 0; i < words.length; i++) words[i].romanization = parts[i].text;
    return;
  }

  // For mismatched readings, reserve one character per word and
  // distribute the rest by cumulative weight.
  weights ??= cumulativeWeights(words);
  const total = weights[weights.length - 1];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    const end = i + 1 === words.length ? text.length : i + 1 + Math.round(extra * weights[i] / total);
    words[i].romanization = text.slice(start, end).trim();
    start = end;
  }
}

export function buildWords(
  { units, weights }: WeightedWords,
  startTime: number,
  endTime: number,
  reading?: string
): TimedSyllable[] {
  const words: TimedSyllable[] = [];
  distributeRanges(units, startTime, endTime, (unit, _, start, end) => {
    words.push({ text: unit.text, start, end, isPartOfWord: unit.isPartOfWord });
  }, weights);
  assignTransliteration(words, reading, weights);
  return words;
}
