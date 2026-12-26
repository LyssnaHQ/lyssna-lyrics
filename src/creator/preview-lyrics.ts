import type { CreatorLine } from "./ttml-creator-model";
import type { Line, Lyrics, Word } from "./types";
import { normalizeSongPart, voicesOf, voiceStyle } from "./song-parts";
import { textOf } from "./creator-text";
import { hasWordRoman, lineReading, lineSpan, lineTimingOnly, readingSpaced, romanParts, romanPieces } from "./line-timing";

function voiceOf(voices: string[], name?: string): Word["sung_by"] {
  return name ? voiceStyle(voices.indexOf(name)) : undefined;
}

function previewWords(line: CreatorLine, voices: string[]) {
  const words: Word[] = [];
  const readings: Word[] | undefined = hasWordRoman(line) ? [] : undefined;
  let text = "";
  let romanization = readings ? "" : (line.romanization ?? "");
  let gap = false;
  for (const unit of line.units) {
    gap ||= !unit.joined;
    if (unit.start === undefined) continue;
    const index = words.length;
    const word = gap && index ? " " + unit.text : unit.text;
    const sung_by = voiceOf(voices, unit.sungBy);
    words.push({
      start_ms: unit.start,
      end_ms: Math.max(unit.start, unit.end ?? unit.start),
      text: word,
      ...(sung_by && { sung_by }),
    });
    text += word;
    gap = false;
    if (!readings) continue;

    // An unfinished word already contributes text. Its reading gets
    // timed pieces only once both boundaries are present.
    const parts = romanParts(unit);
    if (readingSpaced(unit, index)) romanization += " ";
    romanization += parts.join("") || unit.text;
    if (unit.end === undefined) continue;
    let space = readingSpaced(unit, readings.length);
    for (const piece of romanPieces(unit, parts)) {
      readings.push({
        start_ms: piece.start,
        end_ms: piece.end,
        text: space ? " " + piece.text : piece.text,
      });
      space = false;
    }
  }
  return { words, text, romanization, readings };
}

export function toLyrics(lines: CreatorLine[], songwriters?: string[]): Lyrics {
  const shown: Line[] = [];
  // Background vocals sit with the singer before them, as in the TTML file.
  let leadOpposite = lines.find(line => !line.background && line.units.length)?.opposite ?? false;
  let voices: string[] = [];
  for (const line of lines) {
    if (line.part) voices = voicesOf(line.singer ?? "");
    const voice = voiceOf(voices, line.sungBy);
    if (!line.background && line.units.length) leadOpposite = line.opposite;
    const lineTiming = lineTimingOnly(line);
    const span = lineTiming ?? lineSpan(line);
    if (!span) continue;
    const { words, text, romanization, readings } = lineTiming
      ? { words: [], text: textOf(line), romanization: lineReading(line), readings: undefined }
      : previewWords(line, voices);
    if (!lineTiming && !words.length) continue;
    shown.push({
      start_ms: span.start,
      end_ms: span.end,
      text,
      translation: line.translation ?? "",
      romanization,
      ...(readings && { romanization_words: readings }),
      words,
      background: line.background,
      opposite: line.background ? leadOpposite : line.opposite,
      direction: line.direction,
      ...(voice && voice !== "first" && { sung_by: voice }),
      ...(line.part && { section: normalizeSongPart(line.part), section_singer: line.singer, voiceColors: line.voiceColors }),
    });
  }
  return {
    lines: shown,
    songwriters,
    source: "TTML Creator",
    instrumental: false,
    synced: true,
    timing_kind: shown.some((line) => line.words.length) ? "word" : "line",
  };
}
