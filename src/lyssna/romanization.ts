import { lineFromWords } from "./word-groups";
import { useEffect, useState } from "react";
import fallbackSource from "../../vendor/transliteration-2.7.0/readings.json?reading-table";
import { offlineReader } from "./offline-reader";
import { inflate } from "../inline-assets";
import { requestReadings, type ReadingRequest } from "./romanization-client";
import type { Line, Lyrics, Word } from "./types";

const needsReading = /(?!\p{Script=Latin})\p{L}/u;
let pendingFallback: Promise<ReturnType<typeof offlineReader>> | undefined;

// Decompress only if the primary reader fails. All surfaces share one table.
async function loadFallback() {
  try {
    pendingFallback ??= inflate(fallbackSource).arrayBuffer().then(offlineReader);
    const transliterate = await pendingFallback;
    return (text: string) => needsReading.test(text)
      ? text.replace(/\S(?:[\s\S]*\S)?/u, content => transliterate(content).trim() || content)
      : text;
  } catch {
    pendingFallback = undefined;
    return undefined;
  }
}

function suppliedWord(word: Word, text: string) {
  const reading = word.romanization;
  return reading?.trim() ? reading : text;
}

function withReading(line: Line, words: Word[], text = ""): Line {
  if (words.length) text = lineFromWords(words);
  if (!text.trim() || (text === line.text && words.length === line.words.length &&
      words.every((word, i) => word.text === line.words[i].text))) return line;
  return { ...line, text, words, romanization: "", romanization_words: undefined };
}

function integerTimes({ start_ms, end_ms }: Word) {
  return Number.isSafeInteger(start_ms) && Number.isSafeInteger(end_ms);
}

function ordered(words: Word[]) {
  return words.every((word, i) => integerTimes(word)
    && (!i || words[i - 1].start_ms <= word.start_ms));
}

// Only bypass the worker when every line is independent of the song's
// scripts. A single automatic line still needs the whole song for detection.
function hasCompleteReading({ words, text, romanization, romanization_words: pieces }: Line) {
  if (pieces?.length) return ordered(words) && ordered(pieces);
  if (words.length && words.every(word => word.romanization?.trim() && integerTimes(word))) return true;
  if (romanization) return !words.length && !!romanization.trim() && !/[^\x00-\x7f]/.test(romanization);
  return !/[^\x00-\x7f]/.test(text) && (!words.length || lineFromWords(words) === text);
}

function providedLine(line: Line) {
  const { words, romanization, romanization_words: pieces } = line;
  if (!words.length && !pieces?.length) return romanization ? withReading(line, [], romanization.trim()) : line;
  // Match supplied::timed's last source start within one millisecond.
  let next = 0;
  const mapped = pieces?.length ? pieces.map(({ text, start_ms, end_ms }) => {
    while (next < words.length && words[next].start_ms <= start_ms + 1) next++;
    return { ...words[Math.max(0, next - 1)], text, start_ms: start_ms || 0, end_ms: end_ms || 0 };
  }) : words.map(word => ({ ...word, text: suppliedWord(word, word.text) }));
  return withReading(line, mapped);
}

// Only automatic readings are independent of timestamps. Keep every distinct
// line and word split so the engine still selects readers from the whole song.
function prepareReadings(lyrics: Lyrics) {
  const lines: ReadingRequest["lines"] = [];
  const automatic = new Map<string, number>();
  const plan = lyrics.lines.map(line => {
    const authoredWords = line.words.some(word => word.romanization?.trim());
    const romanization = authoredWords ? "" : line.romanization;
    const index = lines.length;
    if (romanization === "" && (line.romanization_words === undefined || line.romanization_words?.length === 0)) {
      const prior = automatic.get(line.text);
      if (prior !== undefined) {
        // Keep fractional timestamps on the normal JSON round-trip path.
        const words = lines[prior].words;
        if (words.length === line.words.length && line.words.every((word, i) =>
          word.text === words[i].text && integerTimes(word))) {
          return { index: prior, authoredWords, repeated: true };
        }
      }
      automatic.set(line.text, index);
    }
    lines.push({
      text: line.text,
      romanization,
      romanization_words: line.romanization_words,
      words: line.words.map(({ text, start_ms, end_ms }) => ({ text, start_ms, end_ms })),
    });
    return { index, authoredWords, repeated: false };
  });
  return { lines, plan };
}

function withLines(lyrics: Lyrics, lines: Line[], estimated = !!lyrics.estimated_words) {
  return lines.some((line, i) => line !== lyrics.lines[i]) ? { ...lyrics, lines, estimated_words: estimated } : lyrics;
}

export async function romanizeLyrics(lyrics: Lyrics, romajiAsWritten = true): Promise<Lyrics> {
  if (!lyrics.lines.some(line => line.romanization_words?.length || line.romanization || needsReading.test(line.text) ||
      line.words.some(word => word.romanization || needsReading.test(word.text)))) return lyrics;

  if (lyrics.lines.every(hasCompleteReading)) {
    return withLines(lyrics, lyrics.lines.map(providedLine));
  }
  const { lines: requestLines, plan } = prepareReadings(lyrics);
  const readings = await requestReadings({
    lines: requestLines,
    options: { romaji_as_written: romajiAsWritten },
  });
  const fallback = readings ? undefined : await loadFallback();
  let estimated = !!lyrics.estimated_words;
  const lines = lyrics.lines.map((line, index) => {
    const { index: readingIndex, authoredWords, repeated } = plan[index];
    const converted = readings?.[readingIndex];
    if (!converted && !authoredWords && readings) return line;

    const convertedWords = converted?.words.map(({ text, start_ms, end_ms, from, estimated: guess }): Word => {
      const source = from === null ? undefined : line.words[from];
      estimated ||= guess;
      return {
        ...source,
        text: source && !line.romanization_words?.length ? suppliedWord(source, text) : text,
        start_ms: repeated && source ? source.start_ms || 0 : start_ms,
        end_ms: repeated && source ? source.end_ms || 0 : end_ms,
        ...(guess ? { estimated: true } : {}),
      };
    });
    const words = convertedWords ?? (
      !readings && line.romanization && !authoredWords ? [] :
      line.words.map(word => ({ ...word, text: suppliedWord(word, fallback?.(word.text) ?? word.text) }))
    );
    const text = words.length ? undefined :
      converted?.text ?? (line.romanization || fallback?.(line.text) || line.text);
    return withReading(line, words, text);
  });
  return withLines(lyrics, lines, estimated);
}

const cache = [new WeakMap<Lyrics, Promise<Lyrics>>(), new WeakMap<Lyrics, Promise<Lyrics>>()];
const readings = new WeakMap<Lyrics, Lyrics>();
const letters = (text: string) => text.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const mostlyLatin = (text: string) => {
  if (!/[^\x00-\x7f]/.test(text)) return /[A-Za-z]/.test(text);
  if (!/\p{Script=Latin}/u.test(text)) return false;
  const letters = text.match(/\p{L}/gu);
  if (!letters) return false;
  // Up to ten percent of the letters may belong to another script.
  const allowed = Math.floor(letters.length / 10);
  let other = 0;
  for (const letter of letters) {
    if (!/\p{Script=Latin}/u.test(letter) && ++other > allowed) return false;
  }
  return true;
};

function withReadings(lyrics: Lyrics, romanized: Lyrics) {
  if (lyrics === romanized) return lyrics;
  let result = readings.get(romanized);
  if (!result) {
    result = {
      ...lyrics,
      lines: lyrics.lines.map((line, index) => {
        const reading = romanized.lines[index];
        return reading && !mostlyLatin(line.text) && letters(line.text) !== letters(reading.text) ? { ...line, reading } : line;
      }),
    };
    readings.set(romanized, result);
  }
  return result;
}

export function useRomanizedLyrics(lyrics: Lyrics | undefined, enabled: boolean, below: boolean, romajiAsWritten: boolean) {
  const [ready, setReady] = useState<{ source: Lyrics; romajiAsWritten: boolean; result: Lyrics }>();
  useEffect(() => {
    if (!enabled || !lyrics) {
      setReady(undefined);
      return;
    }
    let active = true;
    const slot = cache[romajiAsWritten ? 0 : 1];
    let result = slot.get(lyrics);
    if (!result) {
      result = romanizeLyrics(lyrics, romajiAsWritten);
      slot.set(lyrics, result);
    }
    void result.then(result => {
      if (active) setReady({ source: lyrics, romajiAsWritten, result });
    }).catch(() => slot.delete(lyrics));
    return () => { active = false; };
  }, [lyrics, enabled, romajiAsWritten]);
  if (!enabled || !lyrics || ready?.source !== lyrics || ready.romajiAsWritten !== romajiAsWritten) return lyrics;
  return below ? withReadings(lyrics, ready.result) : ready.result;
}
