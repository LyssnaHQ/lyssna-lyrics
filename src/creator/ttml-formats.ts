import { TimeFields } from "../time-fields";
import { fixed } from "../lyssna/motion-format";
import {
  type CreatorLine,
  type CreatorUnit,
  lineSpan,
  lineTimingOnly,
  textOf,
  timed,
} from "./ttml-creator-model";

// Word-timed formats AMLL TTML Tool reads and writes:
// QRC  [lineStart,lineDur]word(start,dur)word(start,dur)
// YRC  [lineStart,lineDur](start,dur,0)word(start,dur,0)word
// LYS  [prop]word(start,dur)word(start,dur); prop 3-8 marks background (6-8)
//      and second singer (2, 5, 8)
// ESLyric  [mm:ss.xx]word[mm:ss.xx]word[mm:ss.xx]; each stamp ends one word
//      and starts the next
export const WORD_FORMATS = ["qrc", "yrc", "lys", "eslrc"] as const;
export type WordFormat = (typeof WORD_FORMATS)[number];
export const EXPORT_FORMATS = ["lrc", ...WORD_FORMATS] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const formatOf = (filename: string) =>
  filename.toLowerCase().match(/\.([a-z]+)$/)?.[1] ?? "";

/** Times belong to this row. Trim and compact its words in place, keeping
 * spaces and empty tokens as syllable breaks. */
function parsedLine(words: CreatorUnit[], prop: number): CreatorLine | undefined {
  if (!words.length) return;
  const first = words[0];
  const last = words[words.length - 1];
  const background = prop <= 2
    ? /^[(（]/.test(first.text.trim()) && /[)）]$/.test(last.text.trim())
    : prop >= 6;
  if (background) {
    first.text = first.text.replace(/^[(（]/, "");
    last.text = last.text.replace(/[)）](\s*)$/, "$1");
  }

  let count = 0;
  let gap = true;
  for (const word of words) {
    const raw = word.text;
    const content = raw.trimStart();
    word.text = content.trimEnd();
    if (!word.text) {
      gap = true;
      continue;
    }
    word.joined = !gap && content.length === raw.length;
    gap = word.text.length !== content.length;
    words[count++] = word;
  }
  if (!count) return;
  if (count < words.length) words.length = count;
  return { units: words, background, opposite: prop % 3 === 2 };
}

function timedWords(body: string, prefix: boolean) {
  const fields = new TimeFields(body);
  const words: CreatorUnit[] = [];
  let at = 0;
  for (let open; (open = fields.next("(")) >= 0;) {
    const start = fields.read(",");
    if (start === undefined) continue;
    const duration = fields.read(prefix ? "," : ")");
    if (duration === undefined || (prefix && fields.read(")") === undefined)) continue;
    const end = start + duration;
    let text = body.slice(at, open);
    at = fields.at;
    if (prefix) {
      // YRC places each time before the text it describes.
      if (words.length) words[words.length - 1].text = text;
      text = "";
    }
    words.push({ text, joined: false, start, end });
  }
  if (prefix && words.length) words[words.length - 1].text = body.slice(at);
  return words;
}

function eslrcWords(row: string) {
  const fields = new TimeFields(row);
  const words: CreatorUnit[] = [];
  let at = 0;
  let start = 0;
  for (let open; (open = fields.next("[")) >= 0;) {
    const minutes = fields.read(":");
    if (minutes === undefined) continue;
    const seconds = fields.read("]", true);
    if (seconds === undefined) continue;
    const end = Math.round((minutes * 60 + seconds) * 1000);
    if (at && at < open) words.push({ text: row.slice(at, open), joined: false, start, end });
    at = fields.at;
    start = end;
  }
  return words;
}

function unwrapQrc(source: string): string {
  const content = source.match(/LyricContent="([\s\S]*?)"\s*\/?>/)?.[1];
  if (!content) return source;
  return content
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function parseWordFormat(
  format: WordFormat,
  source: string,
): CreatorLine[] {
  const lines: CreatorLine[] = [];
  const rows = (format === "qrc" ? unwrapQrc(source) : source).split("\n");
  for (const raw of rows) {
    const row = raw.trim();
    if (!row) continue;
    let words: CreatorUnit[];
    let prop = 0;
    if (format === "eslrc") words = eslrcWords(row);
    else if (format === "lys") {
      const match = row.match(/^\[(\d+)\](.*)$/);
      if (!match) continue;
      prop = Number(match[1]);
      if (prop > 8) prop = 0;
      words = timedWords(match[2], false);
    } else {
      const body = row.match(/^\[\d+,\d+\](.*)$/)?.[1];
      if (body === undefined) continue;
      words = timedWords(body, format === "yrc");
    }
    const parsed = parsedLine(words, prop);
    if (parsed) lines.push(parsed);
  }
  return lines;
}

function lrcStamp(ms: number) {
  const centis = Math.round(ms / 10);
  const minutes = Math.floor(centis / 6000);
  const seconds = (centis % 6000) / 100;
  return `${String(minutes).padStart(2, "0")}:${fixed(seconds, 2).padStart(5, "0")}`;
}

function exportRow(format: ExportFormat, line: CreatorLine) {
  const whole = lineTimingOnly(line);
  if (whole) {
    if (format !== "lrc") return;
    const text = textOf(line);
    return `[${lrcStamp(whole.start)}]${line.background ? `(${text})` : text}`;
  }

  const words = line.units;
  let i = words.findIndex(timed);
  if (i < 0) return;
  const first = i;
  let row = "";
  if (format === "lys") row = `[${(line.opposite ? 2 : 1) + (line.background ? 6 : 3)}]`;
  else if (format !== "eslrc") {
    // Include partially timed units in the authored line span.
    const { start, end } = lineSpan(line)!;
    row = format === "lrc" ? `[${lrcStamp(start)}]` : `[${start},${end - start}]`;
  }

  // A space belongs to the preceding word, before its timing suffix.
  while (i < words.length) {
    const word = words[i];
    const opening = i === first;
    do i++; while (i < words.length && !timed(words[i]));
    const start = word.start!;
    const end = word.end!;
    const next = words[i];
    let text = word.text;
    if (line.background && opening) text = "(" + text;
    if (line.background && !next) text += ")";
    if (next && !next.joined) text += " ";
    if (format === "lrc") row += text;
    else if (format === "eslrc") {
      row += `[${lrcStamp(start)}]${text}`;
      if (!next) row += `[${lrcStamp(end)}]`;
    } else if (format === "yrc") row += `(${start},${end - start},0)${text}`;
    else row += `${text}(${start},${end - start})`;
  }
  return row;
}

export function exportLyrics(format: ExportFormat, lines: CreatorLine[]): string {
  const rows: string[] = [];
  for (const line of lines) {
    const row = exportRow(format, line);
    if (row !== undefined) rows.push(row);
  }
  return rows.join("\n");
}
