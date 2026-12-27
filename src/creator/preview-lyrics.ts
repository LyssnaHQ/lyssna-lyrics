import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import type { Line, Lyrics, Word } from "./types";
import { normalizeSongPart, voicesOf, voiceStyle } from "./song-parts";
import { textOf } from "./creator-text";
import { hasWordRoman, lineReading, lineSpan, lineTimingOnly, readingSpaced, romanParts, romanPieces, unsplitReading } from "./line-timing";

function voiceOf(voices: string[], name?: string): Word["sung_by"] {
  return name ? voiceStyle(voices.indexOf(name)) : undefined;
}

// Reading text appears as soon as a word starts. Add its timed pieces
// once both boundaries are present, counting only completed words for gaps.
function appendReading(readings: Word[], unit: CreatorUnit, word: Word) {
  const single = unsplitReading(unit);
  if (single !== undefined) {
    if (unit.end !== undefined) readings.push({
      start_ms: word.start_ms,
      end_ms: word.end_ms,
      text: readingSpaced(unit, readings.length) ? " " + single : single,
    });
    return single;
  }

  if (unit.end === undefined) return romanParts(unit).join("") || unit.text;
  let space = readingSpaced(unit, readings.length);
  let text = "";
  for (const piece of romanPieces(unit)) {
    text += piece.text;
    readings.push({
      start_ms: piece.start,
      end_ms: piece.end,
      text: space ? " " + piece.text : piece.text,
    });
    space = false;
  }
  return text;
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
    const word: Word = {
      start_ms: unit.start,
      end_ms: Math.max(unit.start, unit.end ?? unit.start),
      text: gap && index ? " " + unit.text : unit.text,
    };
    const voice = voiceOf(voices, unit.sungBy);
    if (voice) word.sung_by = voice;
    words.push(word);
    text += word.text;
    gap = false;
    if (readings) {
      if (readingSpaced(unit, index)) romanization += " ";
      romanization += appendReading(readings, unit, word);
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
    const result: Line = {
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
    };
    if (voice && voice !== "first") result.sung_by = voice;
    if (line.part) {
      result.section = normalizeSongPart(line.part);
      result.section_singer = line.singer;
      result.voiceColors = line.voiceColors;
    }
    shown.push(result);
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

function sameStarts(before: CreatorUnit["romanStarts"], after: CreatorUnit["romanStarts"]) {
  if (before === after) return true;
  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length !== after.length) return false;
    let i = 0;
    while (i < before.length && before[i] === after[i]) i++;
    if (i === before.length) return true;
  }
  // Legacy drafts compare holes and nonfinite starts as null.
  return JSON.stringify(before) === JSON.stringify(after);
}

/** Section labels and their singer assignments alone don't replace live lyrics on close. */
export function lyricsDifferForPreview(before: CreatorLine[], after: CreatorLine[]): boolean {
  if (before === after) return false;
  if (before.length !== after.length) return true;

  // Only a switch of sides needs the default singers from the headings.
  let beforeSinger: string | undefined, afterSinger: string | undefined;
  let beforeVoice: string | undefined, afterVoice: string | undefined;
  for (let index = 0; index < after.length; index++) {
    const line = after[index];
    const original = before[index];
    if (original.part && beforeSinger !== original.singer) {
      beforeSinger = original.singer;
      beforeVoice = undefined;
    }
    if (line.part && afterSinger !== line.singer) {
      afterSinger = line.singer;
      afterVoice = undefined;
    }
    if (original === line) continue;
    if (original.voiceColors !== line.voiceColors &&
        JSON.stringify(original.voiceColors) !== JSON.stringify(line.voiceColors)) return true;
    if (original.direction !== line.direction || original.background !== line.background || original.translation !== line.translation ||
        original.romanization !== line.romanization || original.units.length !== line.units.length) return true;
    if (original.lineTiming?.start !== line.lineTiming?.start || original.lineTiming?.end !== line.lineTiming?.end) return true;
    if (!!original.opposite !== !!line.opposite) {
      if (beforeSinger) beforeVoice ??= voicesOf(beforeSinger)[0];
      if (afterSinger) afterVoice ??= voicesOf(afterSinger)[0];
      if ((original.sungBy ?? beforeVoice) === (line.sungBy ?? afterVoice)) return true;
    }
    if (original.units === line.units) continue;
    for (let at = 0; at < line.units.length; at++) {
      const prior = original.units[at], unit = line.units[at];
      if (prior === unit) continue;
      if (prior.text !== unit.text || prior.joined !== unit.joined ||
          prior.start !== unit.start || prior.end !== unit.end || prior.roman !== unit.roman ||
          prior.romanSpaced !== unit.romanSpaced || !sameStarts(prior.romanStarts, unit.romanStarts)) return true;
    }
  }
  return false;
}
