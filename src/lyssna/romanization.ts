import { hiddenBuildAsset } from "../hidden-builds";
import { lineFromWords } from "./word-groups";
import { useEffect, useState } from "react";
import fallbackSource from "../../vendor/transliteration-2.7.0/readings.json?reading-table";
import { offlineReader } from "./offline-reader";
import { inflate, startScriptWorker } from "../inline-assets";
import asset from "./romanization-asset.json";
import workerSource from "./romanization-worker.js?inline-script";
import type { Lyrics, Word } from "./types";

type RomanizedWord = Pick<Word, "text" | "start_ms" | "end_ms"> & { from: number | null; estimated: boolean };
type RomanizedLine = { text: string; words: RomanizedWord[] } | null;
type Request = {
  lines: { text: string; romanization: string; words: Word[]; romanization_words?: Word[] }[];
  options: { romaji_as_written: boolean };
};

const needsReading = /(?!\p{Script=Latin})\p{L}/u;
const pending = new Map<number, (lines: RomanizedLine[] | null) => void>();
let worker: Worker | undefined;
let timeout: ReturnType<typeof setTimeout> | undefined;
let requestId = 0;

function closeWorker() {
  worker?.terminate();
  worker = undefined;
  clearTimeout(timeout);
  for (const complete of pending.values()) complete(null);
  pending.clear();
}

const privateDigest = import.meta.env.LYSSNA_PRIVATE_ENGINE as string | undefined;

function engineAsset() {
  if (privateDigest) {
    const mirror = hiddenBuildAsset("lyric-romanize-" + privateDigest.slice(0, 12) + ".wasm.gz");
    if (mirror) return { ...asset, mirror, digest: privateDigest };
  }
  return asset;
}

function requestReadings(request: Request): Promise<RomanizedLine[] | null> {
  return new Promise(resolve => {
    try {
      const starting = !worker;
      if (!worker) {
        worker = startScriptWorker(workerSource, "classic");
        worker.onmessage = ({ data }: MessageEvent<{ id: number; lines: string | null }>) => {
          if (!data.lines) return closeWorker();
          const complete = pending.get(data.id);
          try {
            complete?.(JSON.parse(data.lines));
          } catch {
            return closeWorker();
          }
          pending.delete(data.id);
          if (!pending.size) {
            clearTimeout(timeout);
            // Finished readings are cached independently of the WASM dictionary.
            timeout = setTimeout(closeWorker, 20_000);
          }
        };
        worker.onerror = closeWorker;
        worker.onmessageerror = closeWorker;
      }
      const id = ++requestId;
      pending.set(id, resolve);
      clearTimeout(timeout);
      // Allow 20 seconds per mirror plus 10 seconds to initialize and read.
      timeout = setTimeout(closeWorker, privateDigest ? 110_000 : 90_000);
      // The WASM interface uses JSON. Pass it through the worker boundary
      // without structured-cloning every timed word in both directions.
      worker.postMessage({ id, request: JSON.stringify(request), asset: starting ? engineAsset() : undefined });
    } catch {
      closeWorker();
      resolve(null);
    }
  });
}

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

// Only automatic readings are independent of timestamps. Keep every distinct
// line and word split so the engine still selects readers from the whole song.
function prepareReadings(lyrics: Lyrics) {
  const lines: Request["lines"] = [];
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
          word.text === words[i].text && Number.isSafeInteger(word.start_ms) && Number.isSafeInteger(word.end_ms))) {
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

export async function romanizeLyrics(lyrics: Lyrics, romajiAsWritten = true): Promise<Lyrics> {
  if (!lyrics.lines.some(line => line.romanization_words?.length || line.romanization || needsReading.test(line.text) ||
      line.words.some(word => word.romanization || needsReading.test(word.text)))) return lyrics;

  const { lines: requestLines, plan } = prepareReadings(lyrics);
  const readings = await requestReadings({
    lines: requestLines,
    options: { romaji_as_written: romajiAsWritten },
  });
  const fallback = readings ? undefined : await loadFallback();
  let changed = false;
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
    const text = words.length ? lineFromWords(words) :
      converted?.text ?? (line.romanization || fallback?.(line.text) || line.text);
    if (!text.trim() || (text === line.text && words.length === line.words.length &&
        words.every((word, i) => word.text === line.words[i].text))) return line;
    changed = true;
    return { ...line, text, words, romanization: "", romanization_words: undefined };
  });
  return changed ? { ...lyrics, lines, estimated_words: estimated } : lyrics;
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
