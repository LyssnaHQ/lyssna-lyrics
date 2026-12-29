import { estimateWordTiming, type AudioAnalysisData } from "./experimental-word-sync";
import type { Line, Lyrics, Word } from "./lyssna/types";
import { repairTimedLines } from "./word-timing-repairs";
import type { TimedGroup, TimedVocal } from "./vocal-timing";
import { splitPlaybackWords } from "./playback-splits";

export function needsWordSync(lyrics: Lyrics, duration: number) {
  return !lyrics.instrumental && (lyrics.synced || (Number.isFinite(duration) && duration > 0)) &&
    lyrics.lines.length > 0 && lyrics.lines.every((line) => !line.words.length);
}

function normalizedOutput(groups: TimedGroup[], estimated: boolean) {
  const lines: Line[] = [];
  function append(vocal: TimedVocal, opposite: boolean, background: boolean, standalone = false) {
    const units = vocal.syllables;
    // Flatten each finished line so it does not retain intermediate strings.
    const parts = new Array<string>(units.length);
    const words = new Array<Word>(units.length);
    let hasReading = false;
    let space = "";
    for (let i = 0; i < units.length; i++) {
      const word = units[i];
      const part = space + word.text;
      const romanization = word.romanization ? space + word.romanization : undefined;
      space = word.isPartOfWord ? "" : " ";
      parts[i] = part;
      if (romanization) hasReading = true;
      words[i] = { text: part, start_ms: Math.round(word.start * 1_000), end_ms: Math.round(word.end * 1_000),
        romanization, estimated: estimated || word.estimated, sung_by: word.sung_by };
    }
    const text = parts.join("");
    const original = vocal.original;
    if (!text && !original?.text) return;
    // Fill gaps in a partial reading with the original text.
    if (hasReading) for (let i = 0; i < words.length; i++) parts[i] = words[i].romanization ?? parts[i];
    const translation = vocal.translation ?? (estimated ? "" : original?.translation ?? "");
    lines.push({ text: text || original?.text || "", words, background: background || !!original?.background, opposite,
      start_ms: Math.round(vocal.start * 1_000), end_ms: Math.round(vocal.end * 1_000),
      section: original?.section, section_singer: original?.section_singer, voiceColors: original?.voiceColors,
      sung_by: original?.sung_by, ttmlIndex: original?.ttmlIndex, direction: original?.direction,
      standaloneBackground: standalone || original?.standaloneBackground,
      translation, ...(translation === original?.translation && original.translation_words && { translation_words: original.translation_words }),
      romanization: hasReading ? parts.join("") : text === original?.text ? original.romanization : "" });
  }
  for (const group of groups) {
    const opposite = !!group.opposite;
    append(group.lead, opposite, !!group.backgroundOnly, group.backgroundOnly);
    if (group.background) for (const vocal of group.background) append(vocal, opposite, true);
  }
  return lines;
}

function countWords(lines: Line[]) {
  let count = 0;
  for (const line of lines) count += line.words.length;
  return count;
}

export function displayLyrics(lyrics: Lyrics | undefined, wordSync: boolean, duration: number, analysis?: AudioAnalysisData,
  syllables: "off" | "estimated" | "all" = "off") {
  if (!lyrics) return;
  const estimate = wordSync && needsWordSync(lyrics, duration);
  const apple = lyrics.source.startsWith("Apple Music");
  const brackets = lyrics.source === "lrc.red";
  const groups = estimate ? estimateWordTiming(lyrics, duration, analysis)
    : lyrics.synced && (apple || brackets) ? repairTimedLines(lyrics.lines, apple) : undefined;
  if (groups) {
    const lines = normalizedOutput(groups, estimate);
    if (lines.length) lyrics = { ...lyrics, lines, synced: true, estimated_words: estimate,
      estimated_lines: !lyrics.synced, split_words: apple && !estimate && countWords(lines) > countWords(lyrics.lines) };
  }
  // Apple Music can carry Lyssna attribution. Opt providers in by source so
  // Lyssna, Unison, local drafts and new providers keep their own boundaries.
  const eligible = apple || brackets || lyrics.source === "LRCLIB" || (lyrics.source === "Spotify" && lyrics.estimated_words);
  if (eligible && lyrics.synced && !lyrics.instrumental &&
      (syllables === "all" || (syllables === "estimated" && lyrics.estimated_words)))
    return splitPlaybackWords(lyrics);
  return lyrics;
}
