import type { Line, Lyrics, Word } from "./types";
import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { ttmlLinesInSourceOrder } from "../local-lyrics";
import { parseDraft, textOf } from "./creator-text";
import { plain } from "./genius-tokens";
import { lineSpan, lineTimingOnly } from "./line-timing";
import { voicesOf, voiceStyleIndex } from "./song-parts";

export function canSeed(lyrics: Lyrics) {
  return !lyrics.unison && ["Imported TTML", "Imported LRC", "Lyssna", "Apple Music", "lrc.red", "LRCLIB", "Spotify"].includes(lyrics.source);
}

/** Compact the newly imported words before sharing them with the editor. */
function attachTrailingPunctuation(line: CreatorLine) {
  const units = line.units;
  let count = 0;
  for (const unit of units) {
    if (count && /^[\p{Pe}\p{Pf},.!?:;…、。，．？！；：؟،؛।॥]+$/u.test(unit.text)) {
      // Keep the word's timing even if punctuation had its own beat.
      const previous = units[count - 1];
      previous.text += unit.text;
      if (previous.roman) previous.roman += unit.text;
    } else {
      units[count++] = unit;
    }
  }
  if (count < units.length) units.length = count;
  return line;
}

export function fromLyrics(lyrics: Lyrics, {
  preserveSpans = lyrics.source === "Imported TTML" && !lyrics.estimated_words,
} = {}): CreatorLine[] {
  let voices: string[] = [];
  const sourceLines = ttmlLinesInSourceOrder(lyrics.lines);
  const firstLine = sourceLines.findIndex((line) => line.text.trim());
  const result: CreatorLine[] = [];
  const voiceFor = (style?: Word["sung_by"]) =>
    style && voices.length > 1 ? voices[voiceStyleIndex(style) ?? -1] : undefined;
  for (let lineIndex = 0; lineIndex < sourceLines.length; lineIndex++) {
    const line = sourceLines[lineIndex];
    if (line.section) voices = voicesOf(line.section_singer ?? "");
    const authored =
      lyrics.synced &&
      (lyrics.timing_kind !== "line" || lyrics.estimated_words) &&
      line.words.length > 0 &&
      line.words.every((word) => Number.isFinite(word.start_ms) && Number.isFinite(word.end_ms));
    const lineTiming = !authored && lyrics.synced && !lyrics.estimated_lines && line.end_ms > line.start_ms
      ? { start: line.start_ms, end: line.end_ms } : undefined;
    const units: CreatorUnit[] = authored ? [] : lineTiming
      ? line.text.trim().split(/\s+/u).filter(Boolean).map((text) => ({ text, joined: false }))
      : untimedUnits(line.text);
    if (authored) {
      let gap = true;
      for (const word of line.words) {
        const text = word.text.trim();
        if (!text) {
          gap ||= /\s/u.test(word.text);
          continue;
        }
        const sungBy = voiceFor(word.sung_by);
        const roman = word.romanization?.trim();
        units.push({
          text,
          ...(sungBy && { sungBy }),
          joined: !gap && !/^\s/u.test(word.text),
          start: word.start_ms,
          end: word.end_ms,
          ...(roman && { roman }),
        });
        gap = /\s$/u.test(word.text);
      }
    }
    if (!units.length) continue;
    const perWord = authored && applyReadings(units, line);
    const sungBy = voiceFor(line.sung_by);
    const lead: CreatorLine = {
      direction: line.direction,
      units,
      background: line.background,
      opposite: line.opposite,
      ...(lineTiming && { lineTiming }),
      ...(line.translation && { translation: line.translation }),
      ...(line.romanization &&
        !perWord && { romanization: line.romanization }),
      ...(line.section && { part: line.section }),
      ...(line.section && line.section_singer && { singer: line.section_singer }),
      ...(line.section && line.voiceColors && { voiceColors: line.voiceColors }),
      ...(sungBy && { sungBy }),
    };
    if (lineTiming || preserveSpans) result.push(lead);
    else for (const split of splitBrackets(lead, lineIndex === firstLine)) {
      if (split.units.length) result.push(attachTrailingPunctuation(split));
    }
  }
  return result;
}

function appendToGroup<K, V>(groups: Map<K, V[]>, key: K, value: V) {
  const group = groups.get(key);
  if (group) group.push(value);
  else groups.set(key, [value]);
}

/** Restore the generated vocals an older Creator placed after every lead line. */
export function restoreGeneratedBackgroundOrder(lines: CreatorLine[], lyrics: Lyrics): CreatorLine[] {
  if (!lyrics.estimated_words) return lines;
  const lastLead = lines.findLastIndex(line => !line.background);
  if (lastLead < 0 || lastLead === lines.length - 1) return lines;
  if (!lyrics.lines.some(line => line.background && line.ttmlIndex === undefined)) return lines;

  // Generated vocals require an exact match. Mark duplicate keys as
  // ambiguous, even if one of the candidates has already been moved.
  const vocalKey = (start: number, end: number, text: string) =>
    start + " " + end + " " + plain(text);
  type Candidate = { index: number; start: number; end: number };
  const leads = new Map<string, Candidate[]>();
  const tail = new Map<string, number>();
  const starts: (number | undefined)[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const span = lineSpan(line, true);
    if (!span) continue;
    if (index <= lastLead) {
      appendToGroup(leads, plain(textOf(line)), { index, start: span.start, end: span.end });
      starts[index] = span.start;
    } else if (!line.part && !Number.isNaN(span.start) && !Number.isNaN(span.end)) {
      const key = vocalKey(span.start, span.end, textOf(line));
      tail.set(key, tail.has(key) ? -1 : index);
    }
  }
  const moved = new Set<number>();
  const after = new Map<number, CreatorLine[]>();
  let parent: Line | undefined;
  for (const vocal of ttmlLinesInSourceOrder(lyrics.lines)) {
    if (vocal.ttmlIndex !== undefined) {
      parent = vocal;
      continue;
    }
    if (!parent || !vocal.background) continue;
    const match = tail.get(vocalKey(vocal.start_ms, vocal.end_ms, vocal.text));
    if (match === undefined || match < 0 || moved.has(match)) continue;

    // The lead line only needs to overlap the source timing.
    const { start_ms: start, end_ms: end, background } = parent;
    let target = -1;
    for (const row of leads.get(plain(parent.text)) ?? []) {
      if (lines[row.index].background !== background || !(row.start < end && row.end > start)) continue;
      if (target >= 0) {
        target = -1;
        break;
      }
      target = row.index;
    }
    if (target < 0 || target === lastLead) continue;
    while (target < lastLead) {
      const next = lines[target + 1];
      if (!next.background || next.part || (starts[target + 1] ?? -Infinity) > vocal.start_ms) break;
      target++;
    }
    appendToGroup(after, target, lines[match]);
    moved.add(match);
  }
  if (!moved.size) return lines;
  const result: CreatorLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (moved.has(i)) continue;
    result.push(lines[i]);
    const extra = after.get(i);
    if (extra) for (const line of extra) result.push(line);
  }
  return result;
}

/**
 * Words in brackets are backing vocals: each bracketed run moves to a
 * background line of its own after the line, keeping its timings and
 * readings, and a line all in brackets becomes a background line. The
 * song's first line stays as it is even then: an intro of ad-libs such as
 * "(Giga, TeddyLoid)" is the lead.
 */
export function splitBrackets(
  line: CreatorLine,
  firstOfSong = false,
): CreatorLine[] {
  if (line.background) return [line];
  let main: CreatorUnit[] | undefined;
  const echoes: CreatorUnit[][] = [];
  let open: CreatorUnit[] | undefined;
  for (let index = 0; index < line.units.length; index++) {
    const unit = line.units[index];
    if (!open && (index === 0 || !unit.joined) && unit.text.startsWith("(")) {
      main ??= line.units.slice(0, index);
      open = [];
    }
    if (!open) {
      main?.push(unit);
      continue;
    }
    open.push(unit);
    if (unit.text.endsWith(")")) {
      echoes.push(open);
      open = undefined;
    }
  }
  if (open || !main) return [line];
  if (!main.length && firstOfSong) return [line];
  const strip = (units: CreatorUnit[]): CreatorUnit[] =>
    units
      .map((unit, index) => {
        let text = unit.text;
        // A backing line starts like any other line, with a capital.
        if (index === 0)
          text = text
            .slice(1)
            .replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
        if (index === units.length - 1) text = text.replace(/\)$/, "");
        return { ...unit, text, joined: index > 0 && unit.joined };
      })
      .filter((unit) => unit.text);
  const lineTiming = lineTimingOnly(line) && line.lineTiming;
  const backgrounds = echoes.map(
    (units): CreatorLine => ({
      units: strip(units),
      ...(lineTiming && { lineTiming }),
      background: true,
      direction: line.direction,
      opposite: line.opposite,
    }),
  );
  if (!main.length) {
    // The line itself turns background, keeping its section and notes.
    const [first, ...rest] = backgrounds;
    return [{ ...line, ...first }, ...rest].filter((each) => each.units.length);
  }
  // The lead line now starts where a bracket ended: "(Watch it) you're".
  const lead =
    main[0] === line.units[0] ? main : [capitalFirst(main[0]), ...main.slice(1)];
  return [{ ...line, units: lead }, ...backgrounds].filter(
    (each) => each.units.length,
  );
}

export const capitalFirst = (unit: CreatorUnit): CreatorUnit => ({
  ...unit,
  text: unit.text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()),
});

/** A line's words, with the brackets of a line all in brackets kept on them. */
function untimedUnits(text: string): CreatorUnit[] {
  const [parsed] = parseDraft(text.replace(/\|/g, ""));
  if (!parsed) return [];
  if (!parsed.background) return parsed.units;
  const units = [...parsed.units];
  const last = units.length - 1;
  units[0] = { ...units[0], text: `(${units[0].text}` };
  units[last] = { ...units[last], text: `${units[last].text})` };
  return units;
}

/** Brackets to background lines over a whole draft; the same lines when none moved. */
export function bracketsToBackground(lines: CreatorLine[]): CreatorLine[] {
  const first = lines.findIndex((line) => line.units.length);
  let changed = false;
  const next = lines.flatMap((line, index) => {
    const split = splitBrackets(line, index === first);
    if (split.length !== 1 || split[0] !== line) changed = true;
    return split;
  });
  return changed ? next : lines;
}

/** Each timed reading piece in the word it starts in; undefined when one fits none. */
function piecesByUnit(units: CreatorUnit[], pieces?: Word[]) {
  if (!pieces?.length) return;
  const owned = units.map((): Word[] => []);
  let first = 0;
  let previous = -Infinity;
  for (const piece of pieces) {
    const time = piece.start_ms;
    if (time < previous) first = 0;
    previous = time;
    // A prefix of expired words stays expired as time advances. Never
    // discard future words, since the source spans may overlap or reorder.
    let at = first;
    for (; at < units.length; at++) {
      const { start, end } = units[at];
      if (start !== undefined && time < Math.max(end ?? start, start + 1)) {
        if (time + 1 >= start) break;
      } else if (at === first) first++;
    }
    if (at === units.length) return;
    owned[at].push(piece);
  }
  return owned;
}

/** Imported units are private to the new draft until fromLyrics returns. */
function applyReadings(units: CreatorUnit[], line: Line) {
  const pieces = piecesByUnit(units, line.romanization_words);
  if (pieces) {
    for (let i = 0; i < units.length; i++) applyPieces(units[i], pieces[i]);
    return true;
  }
  if (units.length < 2 || !line.romanization) return false;
  const readings = line.romanization.trim().split(/\s+/);
  if (readings.length !== units.length) return false;
  for (let i = 0; i < units.length; i++) units[i].roman ??= readings[i];
  return true;
}

function applyPieces(unit: CreatorUnit, pieces: Word[]) {
  let roman = "";
  let count = 0;
  for (const piece of pieces) {
    const text = piece.text.trim();
    if (!text) continue;
    if (count) roman += "|";
    roman += text;
    count++;
  }
  // A Latin word the transliteration left out comes back as itself.
  if (!count || (count === 1 && roman === unit.text)) return;
  unit.roman = roman;
  unit.romanSpaced = /^\s/.test(pieces[0].text);
  if (pieces.length > 1) {
    const starts: number[] = [];
    for (let i = 1; i < pieces.length; i++) starts.push(pieces[i].start_ms);
    unit.romanStarts = starts;
  }
}
