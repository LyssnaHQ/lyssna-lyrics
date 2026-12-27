import type { Line, Word } from "./lyssna/types";
import { collapseWhitespace } from "./whitespace";
import { splitWords, type WordUnit } from "./word-segmentation";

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

export function getTextWeight(text: string): number {
  const compact = text.replace(/[\s.,!?;:'"()[\]{}\-—–…@#$%^&*~`]/g, "");

  return Math.max(1, compact.length || text.trim().length);
}

function capitalizeLeadingLetter(text: string | undefined): string | undefined {
  if (!text) return text;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const isAlphabetic = char.toLowerCase() !== char.toUpperCase();
    if (!isAlphabetic) {
      continue;
    }

    if (char === char.toLowerCase()) {
      return `${text.slice(0, index)}${char.toUpperCase()}${text.slice(index + 1)}`;
    }

    if (char === char.toUpperCase()) {
      return text;
    }
  }

  return text;
}

export function capitalizeFirstGeneratedWord(words: TimedSyllable[]) {
  if (!words.length) return;

  words[0].text = capitalizeLeadingLetter(words[0].text) ?? words[0].text;

  if (words[0].romanization !== undefined) {
    words[0].romanization = capitalizeLeadingLetter(words[0].romanization);
  }
}

export function distributeRanges<T extends { text: string }>(
  parts: T[],
  startTime: number,
  endTime: number,
  emit: (part: T, index: number, start: number, end: number) => void
) {
  if (!parts.length) return;
  const start = Number.isFinite(startTime) ? startTime : 0;
  const end = Number.isFinite(endTime) ? Math.max(start, endTime) : start;
  if (parts.length === 1) return emit(parts[0], 0, start, end);

  // Keep cumulative weights only. The last part ends exactly at the supplied time.
  let total = 0;
  const weights = parts.map(part => total += getTextWeight(part.text));
  const duration = end - start;
  let cursor = start;
  for (let i = 0; i < parts.length; i++) {
    const next = i === parts.length - 1 || duration <= 0 ? end : start + (duration * weights[i]) / total;
    emit(parts[i], i, cursor, next);
    cursor = next;
  }
}

export function assignTransliteration(words: TimedSyllable[], reading: string | undefined) {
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
  let total = 0;
  const weights = words.map(word => total += getTextWeight(word.text));
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    const end = i + 1 === words.length ? text.length : i + 1 + Math.round(extra * weights[i] / total);
    words[i].romanization = text.slice(start, end).trim();
    start = end;
  }
}

export function buildWords(
  wordUnits: WordUnit[],
  startTime: number,
  endTime: number
): TimedSyllable[] {
  const words: TimedSyllable[] = [];
  distributeRanges(wordUnits, startTime, endTime, (unit, _, start, end) => {
    words.push({
      text: unit.text,
      start,
      end,
      isPartOfWord: unit.isPartOfWord,
    });
  });
  return words;
}
