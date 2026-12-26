import { ConvertLineLyricsToExperimentalWordSync, ConvertStaticLyricsToExperimentalWordSync, ExtractBracketBackgroundVocals, RepairAppleMusicWordSync, type AudioAnalysisData } from "./experimental-word-sync";
import type { Line, Lyrics, Word } from "./lyssna/types";
import { joinedWords } from "./lyssna/word-groups";
import { splitPlaybackWords } from "./playback-splits";

type Syllable = { Text: string; StartTime: number; EndTime: number; IsPartOfWord: boolean; TransliteratedText?: string; estimated?: boolean; sung_by?: Word["sung_by"] };
type Vocal = { StartTime: number; EndTime: number; Syllables: Syllable[]; TranslatedText?: string; original?: Line };
type Group = { Type: "Vocal"; OppositeAligned: boolean; Lead: Vocal; Background?: Vocal[]; BackgroundOnly?: boolean };
type TimingResult = { Type: string; Content?: Group[]; experimentalWordSync?: boolean };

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
        EndTime: word.end_ms / 1_000, IsPartOfWord: index + 1 < line.words.length && joinedWords(word, line.words[index + 1]),
        TransliteratedText: word.romanization?.trim(), estimated: word.estimated, sung_by: word.sung_by })) };
    const last = groups.at(-1);
    if (line.background && last?.OppositeAligned === line.opposite) (last.Background ??= []).push(vocal);
    else groups.push({ Type: "Vocal", Lead: vocal, OppositeAligned: line.opposite });
  }
  return groups;
}

function normalizedOutput(result: TimingResult) {
  const estimated = !!result.experimentalWordSync;
  const lines: Line[] = [];
  function append(vocal: Vocal, opposite: boolean, background: boolean, standalone = false) {
    const units = vocal.Syllables;
    const parts = new Array<string>(units.length);
    let hasReading = false;
    const words = units.map((word, i) => {
      const space = i > 0 && !units[i - 1].IsPartOfWord ? " " : "";
      const part = space + word.Text;
      const romanization = word.TransliteratedText ? space + word.TransliteratedText : undefined;
      parts[i] = part;
      if (romanization) hasReading = true;
      return { text: part, start_ms: Math.round(word.StartTime * 1_000), end_ms: Math.round(word.EndTime * 1_000),
        romanization, estimated: estimated || word.estimated, sung_by: word.sung_by };
    });
    const text = parts.join("");
    const original = vocal.original;
    if (!text && !original?.text) return;
    // Fill gaps in a partial reading with the original text.
    if (hasReading) for (let i = 0; i < words.length; i++) parts[i] = words[i].romanization ?? parts[i];
    const translation = vocal.TranslatedText ?? (estimated ? "" : original?.translation ?? "");
    lines.push({ text: text || original?.text || "", words, background: background || !!original?.background, opposite,
      start_ms: Math.round(vocal.StartTime * 1_000), end_ms: Math.round(vocal.EndTime * 1_000),
      section: original?.section, section_singer: original?.section_singer, voiceColors: original?.voiceColors,
      sung_by: original?.sung_by, ttmlIndex: original?.ttmlIndex, direction: original?.direction,
      standaloneBackground: standalone || original?.standaloneBackground,
      translation, ...(translation === original?.translation && original.translation_words && { translation_words: original.translation_words }),
      romanization: hasReading ? parts.join("") : text === original?.text ? original.romanization : "" });
  }
  for (const group of result.Content ?? []) {
    const opposite = !!group.OppositeAligned;
    append(group.Lead, opposite, !!group.BackgroundOnly, group.BackgroundOnly);
    if (group.Background) for (const vocal of group.Background) append(vocal, opposite, true);
  }
  return lines;
}

export function displayLyrics(lyrics: Lyrics | undefined, wordSync: boolean, duration: number, analysis?: AudioAnalysisData,
  syllables: "off" | "estimated" | "all" = "off") {
  if (!lyrics) return;
  const estimate = wordSync && needsWordSync(lyrics, duration);
  const apple = lyrics.source.startsWith("Apple Music");
  const brackets = lyrics.source === "lrc.red";
  const wordTimed = !estimate && lyrics.synced && (apple || brackets) && lyrics.lines.some(line => line.words.length);
  if (estimate || wordTimed) {
    const input = wordTimed ? { Type: "Syllable", Content: wordTimedInput(lyrics) } : lyrics.synced
      ? { Type: "Line", Content: lineTimedInput(lyrics) } : { Type: "Static", Lines: lineTimedInput(lyrics) };
    const result: TimingResult = estimate ? lyrics.synced
      ? ConvertLineLyricsToExperimentalWordSync(input, analysis) : ConvertStaticLyricsToExperimentalWordSync(input, analysis, duration / 1_000)
      : apple ? RepairAppleMusicWordSync(input) : ExtractBracketBackgroundVocals(input, true);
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
