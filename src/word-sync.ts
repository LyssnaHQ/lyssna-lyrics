import { ConvertLineLyricsToExperimentalWordSync, ConvertStaticLyricsToExperimentalWordSync, ExtractBracketBackgroundVocals, RepairAppleMusicWordSync, type AudioAnalysisData } from "./experimental-word-sync";
import type { Line, Lyrics, Word } from "./lyssna/types";
import { cutAt, fitSplitToTiming, MIN_SPLIT_MS, readLearnedSplits, suggestSplit } from "./creator/ttml-syllables";

type Syllable = { Text: string; StartTime: number; EndTime: number; IsPartOfWord: boolean; TransliteratedText?: string; estimated?: boolean; sung_by?: Word["sung_by"] };
type Vocal = { StartTime: number; EndTime: number; Syllables: Syllable[]; TranslatedText?: string; original?: Line };
type Group = { Type: "Vocal"; OppositeAligned: boolean; Lead: Vocal; Background?: Vocal[]; BackgroundOnly?: boolean };
type TimingResult = { Type: string; Content?: Group[]; experimentalWordSync?: boolean; lineTimingOnly?: boolean };

export function needsWordSync(lyrics: Lyrics, duration: number) {
  return !lyrics.instrumental && (lyrics.synced || (Number.isFinite(duration) && duration > 0)) &&
    lyrics.lines.length > 0 && lyrics.lines.every((line) => !line.words.length);
}

function lineTimedInput(lyrics: Lyrics) {
  return lyrics.lines.map((line) => ({ Type: "Vocal", Text: line.text, StartTime: line.start_ms / 1_000,
    EndTime: line.end_ms / 1_000, TranslatedText: line.translation || undefined,
    TransliteratedText: line.romanization || undefined, OppositeAligned: line.opposite, original: line }));
}

function wordTimedInput(lyrics: Lyrics) {
  const groups: Group[] = [];
  for (const line of lyrics.lines) {
    const vocal: Vocal = { StartTime: line.start_ms / 1_000, EndTime: line.end_ms / 1_000, original: line,
      Syllables: line.words.map((word, index) => ({ Text: word.text.trim(), StartTime: word.start_ms / 1_000,
        EndTime: word.end_ms / 1_000, IsPartOfWord: index + 1 < line.words.length &&
          !/\s$/.test(word.text) && !/^\s/.test(line.words[index + 1].text),
        TransliteratedText: word.romanization?.trim(), estimated: word.estimated, sung_by: word.sung_by })) };
    const last = groups.at(-1);
    if (line.background && last?.OppositeAligned === line.opposite) (last.Background ??= []).push(vocal);
    else groups.push({ Type: "Vocal", Lead: vocal, OppositeAligned: line.opposite });
  }
  return groups;
}

// Reuse suggestions across repeated choruses, but fit each occurrence to its own timing.
function estimatedSplitter() {
  const learned = readLearnedSplits();
  const cache = new Map<string, number[]>();
  return (word: Word, text: string, space: string): Word | Word[] => {
    const { start_ms: start, end_ms: end } = word;
    if (end - start < MIN_SPLIT_MS || !/[a-z]/i.test(text)) return word;
    let cuts = cache.get(text);
    if (!cuts) {
      cuts = suggestSplit(text, learned);
      cache.set(text, cuts);
    }
    if (!cuts.length) return word;
    const parts = cutAt(text, fitSplitToTiming(text, cuts, { start, end }));
    const boundary = (i: number) => start + Math.round((end - start) * i / parts.length);
    return parts.map((part, i) => ({
      ...word, text: i ? part : space + part, start_ms: boundary(i), end_ms: boundary(i + 1),
    }));
  };
}

function normalizedOutput(result: TimingResult, splitEstimated: boolean) {
  const estimated = !!result.experimentalWordSync;
  const split = estimated && splitEstimated && !result.lineTimingOnly ? estimatedSplitter() : undefined;
  function lineFrom(vocal: Vocal, opposite: boolean, background: boolean): Line {
    const units = vocal.Syllables;
    const words: Word[] = units.flatMap((word, index) => {
      const space = index > 0 && !units[index - 1].IsPartOfWord ? " " : "";
      const timed = { text: space + word.Text, start_ms: Math.round(word.StartTime * 1_000), end_ms: Math.round(word.EndTime * 1_000),
        romanization: word.TransliteratedText ? space + word.TransliteratedText : undefined, estimated: estimated || word.estimated,
        sung_by: word.sung_by };
      // Preserve aligned readings and tokens already segmented by the timing engine.
      return split && !timed.romanization && !word.IsPartOfWord && !units[index - 1]?.IsPartOfWord
        ? split(timed, word.Text, space) : timed;
    });
    const start = Math.round(vocal.StartTime * 1_000);
    const text = words.map((word) => word.text).join("");
    const original = vocal.original;
    const hasWordReading = words.some((word) => word.romanization);
    const translation = vocal.TranslatedText ?? (estimated ? "" : original?.translation ?? "");
    return { text: text || original?.text || "", words: result.lineTimingOnly ? [] : words, background: background || !!original?.background, opposite,
      start_ms: start, end_ms: Math.round(vocal.EndTime * 1_000),
      section: original?.section, section_singer: original?.section_singer, voiceColors: original?.voiceColors,
      sung_by: original?.sung_by, ttmlIndex: original?.ttmlIndex,
      translation, ...(translation === original?.translation && original.translation_words && { translation_words: original.translation_words }),
      romanization: hasWordReading ? words.map((word) => word.romanization ?? word.text).join("") : text === original?.text ? original.romanization : "" };
  }
  return result.Content?.flatMap((group) => [
    lineFrom(group.Lead, !!group.OppositeAligned, group.BackgroundOnly || group.Lead.original?.background === true),
    ...(group.Background?.map((vocal) => lineFrom(vocal, !!group.OppositeAligned, true)) ?? []),
  ]).filter((line) => line.text) ?? [];
}

export function displayLyrics(lyrics: Lyrics | undefined, wordSync: boolean, duration: number, analysis?: AudioAnalysisData, splitEstimated = false) {
  if (!lyrics) return;
  const estimate = wordSync && needsWordSync(lyrics, duration);
  const apple = lyrics.source.startsWith("Apple Music");
  const brackets = lyrics.source === "lrc.red";
  if (estimate || (lyrics.synced && (apple || brackets))) {
    const wordTimed = lyrics.lines.some((line) => line.words.length);
    const input = wordTimed ? { Type: "Syllable", Content: wordTimedInput(lyrics) } : lyrics.synced
      ? { Type: "Line", Content: lineTimedInput(lyrics) } : { Type: "Static", Lines: lineTimedInput(lyrics) };
    const result: TimingResult = estimate ? lyrics.synced
      ? ConvertLineLyricsToExperimentalWordSync(input, analysis) : ConvertStaticLyricsToExperimentalWordSync(input, analysis, duration / 1_000)
      : apple && wordTimed ? RepairAppleMusicWordSync(input)
        : brackets && wordTimed ? ExtractBracketBackgroundVocals(input, true) : input;
    if (result !== input && result.Type === "Syllable") {
      const lines = normalizedOutput(result, splitEstimated);
      if (lines.length) lyrics = { ...lyrics, lines, synced: true, estimated_words: !!result.experimentalWordSync,
        estimated_lines: !lyrics.synced, split_words: apple && !estimate && lines.reduce((sum, line) => sum + line.words.length, 0) >
          lyrics.lines.reduce((sum, line) => sum + line.words.length, 0) };
    }
  }
  return lyrics;
}
