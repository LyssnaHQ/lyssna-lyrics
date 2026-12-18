import { ConvertLineLyricsToExperimentalWordSync, ConvertStaticLyricsToExperimentalWordSync, ExtractBracketBackgroundVocals, RepairAppleMusicWordSync, type AudioAnalysisData } from "./experimental-word-sync";
import type { Line, Lyrics, Word } from "./lyssna/types";
import { cutAt, fitSplitToTiming, readLearnedSplits, suggestSplit } from "./creator/ttml-syllables";
import { syllableGuide } from "./creator/syllable-guide";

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
function splitPlaybackWords(lyrics: Lyrics): Lyrics {
  const minimum = syllableGuide().min_split_ms;
  const learned = readLearnedSplits();
  const cache = new Map<string, number[]>();
  function split(word: Word, index: number, words: Word[]): Word | Word[] {
    const { start_ms: start, end_ms: end } = word;
    if (word.romanization || !(end - start >= minimum) || !/[a-z]/i.test(word.text)) return word;
    // Spaces can belong to either neighbour. Leave already joined syllables intact.
    if (index && !/\s$/.test(words[index - 1].text) && !/^\s/.test(word.text)) return word;
    if (index + 1 < words.length && !/\s$/.test(word.text) && !/^\s/.test(words[index + 1].text)) return word;
    const text = word.text.trim();
    let cuts = cache.get(text);
    if (!cuts) {
      cuts = suggestSplit(text, learned);
      cache.set(text, cuts);
    }
    if (!cuts.length) return word;
    const parts = cutAt(text, fitSplitToTiming(text, cuts, { start, end }));
    if (parts.length < 2) return word;
    const offset = word.text.indexOf(text);
    parts[0] = word.text.slice(0, offset) + parts[0];
    parts[parts.length - 1] += word.text.slice(offset + text.length);
    const boundary = (i: number) => start + Math.round((end - start) * i / parts.length);
    return parts.map((part, i) => ({
      ...word, text: part, start_ms: boundary(i), end_ms: boundary(i + 1),
    }));
  }
  let changed = false;
  const lines = lyrics.lines.map(line => {
    if (!line.words.length || line.romanization_words?.length) return line;
    const words = line.words.flatMap(split);
    if (words.length === line.words.length) return line;
    changed = true;
    return { ...line, words };
  });
  return changed ? { ...lyrics, lines, syllable_splits: !lyrics.estimated_words } : lyrics;
}

function normalizedOutput(result: TimingResult) {
  const estimated = !!result.experimentalWordSync;
  function lineFrom(vocal: Vocal, opposite: boolean, background: boolean, standalone = false): Line {
    const units = vocal.Syllables;
    const words: Word[] = units.map((word, index) => {
      const space = index > 0 && !units[index - 1].IsPartOfWord ? " " : "";
      return { text: space + word.Text, start_ms: Math.round(word.StartTime * 1_000), end_ms: Math.round(word.EndTime * 1_000),
        romanization: word.TransliteratedText ? space + word.TransliteratedText : undefined, estimated: estimated || word.estimated,
        sung_by: word.sung_by };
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
      standaloneBackground: standalone || original?.standaloneBackground,
      translation, ...(translation === original?.translation && original.translation_words && { translation_words: original.translation_words }),
      romanization: hasWordReading ? words.map((word) => word.romanization ?? word.text).join("") : text === original?.text ? original.romanization : "" };
  }
  return result.Content?.flatMap((group) => [
    lineFrom(group.Lead, !!group.OppositeAligned, group.BackgroundOnly || group.Lead.original?.background === true, group.BackgroundOnly),
    ...(group.Background?.map((vocal) => lineFrom(vocal, !!group.OppositeAligned, true)) ?? []),
  ]).filter((line) => line.text) ?? [];
}

export function displayLyrics(lyrics: Lyrics | undefined, wordSync: boolean, duration: number, analysis?: AudioAnalysisData,
  syllables: "off" | "estimated" | "all" = "off") {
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
      const lines = normalizedOutput(result);
      if (lines.length) lyrics = { ...lyrics, lines, synced: true, estimated_words: !!result.experimentalWordSync,
        estimated_lines: !lyrics.synced, split_words: apple && !estimate && lines.reduce((sum, line) => sum + line.words.length, 0) >
          lyrics.lines.reduce((sum, line) => sum + line.words.length, 0) };
    }
  }
  // Apple Music can carry Lyssna attribution. Opt providers in by source so
  // Lyssna, Unison, local drafts and new providers keep their own boundaries.
  const eligible = apple || brackets || lyrics.source === "LRCLIB" || (lyrics.source === "Spotify" && lyrics.estimated_words);
  if (eligible && lyrics.synced && !lyrics.instrumental &&
      (syllables === "all" || (syllables === "estimated" && lyrics.estimated_words)))
    return splitPlaybackWords(lyrics);
  return lyrics;
}
