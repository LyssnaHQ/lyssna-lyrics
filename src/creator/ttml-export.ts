import { romanParts, unsplitReading } from "./line-timing";
import { LYSSNA_NS, voiceKey, voicePalette } from "./voice-palette";
import { voicesOf, type SongSection } from "./song-parts";
import {
  defaultMetadata, filled, formatTime, hasWordRoman, lineDirection, lineReading,
  lineSpan, lineTimingOnly, readingSpaced, RESERVED_META_KEYS, romanPieces,
  sectionFrom, songwriterNames, textOf,
  type CreatorLine, type MetaEntry, type SongMeta,
} from "./ttml-creator-model";

function directionAttribute(line: CreatorLine) {
  const direction = lineDirection(line);
  return line.direction || direction === "rtl" ? ` tts:direction="${direction}"` : "";
}

const escape = (text: string) =>
  !/[&<>"]/.test(text) ? text : text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function spans(
  line: CreatorLine,
  roman = false,
  voice?: string,
  voices?: string[],
): string {
  let result = "";
  let index = 0;
  let previousEnd: number | undefined;
  let endText = "";
  for (const unit of line.units) {
    const { start, end } = unit;
    if (start === undefined || end === undefined) continue;
    const spaced = roman ? readingSpaced(unit, index) : index > 0 && !unit.joined;
    if (spaced) result += " ";
    index++;

    const { sungBy } = unit;
    let attributes = voice && sungBy && sungBy !== voice && voices?.includes(sungBy)
      ? ` lyssna:voice="${escape(sungBy)}"` : "";
    let text = unit.text;
    if (roman) {
      // Readers match one span per word. Preserve finer timings in Lyssna attributes.
      const single = unsplitReading(unit);
      const parts = single === undefined ? romanParts(unit) : undefined;
      text = single ?? (parts?.join("") || unit.text);
      if (parts && parts.length > 1) {
        const pieces = romanPieces(unit, parts);
        const starts: string[] = [];
        for (let i = 1; i < pieces.length; i++) starts.push(formatTime(pieces[i].start));
        attributes += ` lyssna:pieces="${escape(parts.join("|"))}" lyssna:starts="${starts.join(" ")}"`;
      }
    }
    const beginText = previousEnd === start ? endText : formatTime(start);
    previousEnd = Math.max(start, end);
    endText = formatTime(previousEnd);
    result += `<span begin="${beginText}" end="${endText}"${attributes}>${escape(text)}</span>`;
  }
  return result;
}

function extras(line: CreatorLine, romanization?: string) {
  const translation = line.translation ? `<span ttm:role="x-translation">${escape(line.translation)}</span>` : "";
  return romanization ? translation + `<span ttm:role="x-roman">${escape(romanization)}</span>` : translation;
}

function documentStart(directional: boolean) {
  return `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"${directional ? ' xmlns:tts="http://www.w3.org/ns/ttml#styling"' : ""}`;
}

export function untimedFormatTtml(lines: CreatorLine[]) {
  let body = "";
  for (const line of lines) {
    const text = escape(textOf(line));
    body += `<p${directionAttribute(line)}>${line.background ? `<span ttm:role="x-bg">${text}</span>` : text}</p>`;
  }
  return `${documentStart(body.includes("tts:direction="))}><body><div>${body}</div></body></tt>`;
}

interface Paragraph {
  lead?: CreatorLine;
  backgrounds: { line: CreatorLine; start: number; end: number }[];
  begin: number;
  finish: number;
  section?: SongSection;
}

type TimedRows = readonly { exportSpan: ReturnType<typeof lineSpan> }[];

export function ttmlParagraphs(lines: CreatorLine[], rows?: TimedRows) {
  const paragraphs: Paragraph[] = [];
  let section: SongSection | undefined;
  let wordTimed = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    section = sectionFrom(line) ?? section;
    const span = rows ? rows[i].exportSpan : lineSpan(line, true);
    if (!span) continue;
    wordTimed ||= !lineTimingOnly(line);
    const { start, end } = span;
    if (line.background) {
      const last = paragraphs.at(-1);
      const leadTiming = last?.lead && lineTimingOnly(last.lead);
      const fitsLead = !leadTiming || (start >= leadTiming.start && end <= leadTiming.end);
      const background = { line, start, end };
      if (last && !section && fitsLead) {
        last.backgrounds.push(background);
        last.begin = Math.min(last.begin, start);
        last.finish = Math.max(last.finish, end);
      } else paragraphs.push({ backgrounds: [background], section, begin: start, finish: end });
    } else paragraphs.push({ lead: line, backgrounds: [], section, begin: start, finish: end });
    section = undefined;
  }
  return { paragraphs, wordTimed };
}

function amllMetadata(entries: MetaEntry[], meta: SongMeta) {
  let result = "";
  function append(key: string, values: string[]) {
    for (const value of filled(values)) result += `<amll:meta key="${escape(key)}" value="${escape(value)}"/>`;
  }
  for (const entry of entries) {
    const key = entry.key.trim();
    if (key && entry.key !== "songwriters" && !RESERVED_META_KEYS.includes(key)) append(key, entry.values);
  }
  if (meta.album) append("album", [meta.album]);
  if (meta.spotifyId) append("spotifyId", [meta.spotifyId]);
  return result;
}

interface RenderedParagraph {
  paragraph: Paragraph;
  singer?: string;
  xml: string;
  bodyOffset: number;
  reading?: string;
  directional: boolean;
  lyssna: boolean;
}

/** Only retain the latest export per editor, including any backing vocals. */
export function createDraftExporter() {
  const cache: RenderedParagraph[] = [];
  return (lines: CreatorLine[], meta: SongMeta, entries: MetaEntry[], rows?: TimedRows) =>
    serializeTtml(lines, meta, entries, cache, rows);
}

function renderParagraph(paragraph: Paragraph, index: number, singer: string | undefined, voices: string[],
  previous?: RenderedParagraph): RenderedParagraph {
  // Position determines the TTML key. An earlier section edit can change the
  // inherited singer even when none of the lines in this paragraph changed.
  if (previous && previous.singer === singer && previous.paragraph.lead === paragraph.lead &&
      previous.paragraph.backgrounds.length === paragraph.backgrounds.length &&
      paragraph.backgrounds.every(({ line }, i) => previous.paragraph.backgrounds[i].line === line))
    return previous;

  const first = paragraph.lead ?? paragraph.backgrounds[0].line;
  const { begin, finish } = paragraph;
  let reading: string | undefined;
  // Who sings is Lyssna's own detail, so other readers see only the
  // lead and second-singer sides the draft marks.
  const agent = first.opposite ? "v2" : "v1";
  // In the editor every line defaults to the first section singer. In TTML
  // a background span inherits the paragraph voice and words inherit their line.
  const voiceForLine = (line: CreatorLine) => {
    if (voices.length < 2) return;
    return line.sungBy && voices.includes(line.sungBy) ? line.sungBy : voices[0];
  };
  const lineVoice = voiceForLine(first);
  let lead = "";
  if (paragraph.lead) {
    const line = paragraph.lead;
    if (lineTimingOnly(line)) {
      lead = escape(textOf(line)) + extras(line, lineReading(line));
    } else {
      const wordRoman = hasWordRoman(line);
      if (wordRoman) reading = [`<text for="L${index + 1}">`, spans(line, true), "</text>"].join("");
      lead = spans(line, false, lineVoice, voices) + extras(line, wordRoman ? undefined : line.romanization);
    }
  }
  let backgrounds = "";
  for (const { line, start, end } of paragraph.backgrounds) {
    const voice = voiceForLine(line);
    const override = voice && voice !== lineVoice ? ` lyssna:voice="${escape(voice)}"` : "";
    const text = lineTimingOnly(line) ? escape(textOf(line)) : spans(line, false, voice, voices);
    backgrounds += `<span ttm:role="x-bg"${directionAttribute(line)} begin="${formatTime(start)}" end="${formatTime(end)}"${override}>${text}</span>`;
  }
  // Join each paragraph once so a cached draft need not retain a tree of
  // intermediate strings for every word, escape and timestamp.
  const xml = [`<p${directionAttribute(first)} begin="${formatTime(begin)}" end="${formatTime(finish)}" ttm:agent="${agent}"${lineVoice ? ` lyssna:voice="${escape(lineVoice)}"` : ""} itunes:key="L${index + 1}">`,
    lead, backgrounds, "</p>"].join("");
  return {
    paragraph, singer, xml, reading, bodyOffset: 0,
    directional: xml.includes("tts:direction="),
    lyssna: xml.includes("lyssna:voice") || !!reading?.includes("lyssna:pieces"),
  };
}

/** Apple-style TTML with line timing or authored word spans. */
export function toTtml(
  lines: CreatorLine[],
  meta: SongMeta,
  entries: MetaEntry[] = defaultMetadata(meta),
): string {
  return serializeTtml(lines, meta, entries);
}

function serializeTtml(
  lines: CreatorLine[],
  meta: SongMeta,
  entries: MetaEntry[],
  cache?: RenderedParagraph[],
  rows?: TimedRows,
): string {
  const { paragraphs, wordTimed } = ttmlParagraphs(lines, rows);
  if (cache) cache.length = paragraphs.length;
  let singer: string | undefined;
  let voices: string[] = [];
  const opposite = lines.some((line) => line.opposite);
  let end = 0;
  let readings = "";
  // Collect namespace usage from the pieces. Searching the whole document
  // would force the engine to copy all the text again on each keystroke.
  let directional = false;
  let lyssna = lines.some(line => line.part && line.singer);
  const sections: {
    section?: SongSection;
    begin: number;
    end: number;
    voices: string[];
    content: RenderedParagraph[];
  }[] = [];
  paragraphs.forEach((paragraph, index) => {
    const { begin, finish } = paragraph;
    end = Math.max(end, finish);
    if (paragraph.section) {
      singer = paragraph.section.singer;
      voices = singer ? voicesOf(singer) : [];
    }
    const result = renderParagraph(paragraph, index, singer, voices, cache?.[index]);
    if (cache) cache[index] = result;
    if (result.reading) readings += result.reading;
    directional ||= result.directional;
    lyssna ||= result.lyssna;
    const last = sections.at(-1);
    if (!last || paragraph.section)
      sections.push({
        section: paragraph.section,
        begin,
        end: finish,
        voices,
        content: [result],
      });
    else {
      last.end = Math.max(last.end, finish);
      last.content.push(result);
    }
  });
  // Apple's attribute is itunes:songPart. Spicy Lyrics drops every line of
  // a section marked Instrumental, so sung lines never carry that mark.
  let body = "";
  for (const { section, begin, end, content } of sections) {
    const header = `<div begin="${formatTime(begin)}" end="${formatTime(end)}"${section && section.part.toLowerCase() !== "instrumental" ? ` itunes:songPart="${escape(section.part)}"` : ""}${section?.singer ? ` lyssna:singer="${escape(section.singer)}"` : ""}>`;
    directional ||= header.includes("tts:direction=");
    lyssna ||= header.includes("lyssna:voice");
    body += header;
    for (const part of content) {
      part.bodyOffset = body.length;
      body += part.xml;
    }
    body += "</div>";
  }
  if (!body) body = `<div begin="${formatTime(0)}" end="${formatTime(0)}"></div>`;
  const songwriters = songwriterNames(entries) ?? [];
  const palette = voicePalette(lines);
  let metadata = '<ttm:agent type="person" xml:id="v1"></ttm:agent>';
  if (opposite) metadata += '<ttm:agent type="other" xml:id="v2"></ttm:agent>';
  for (const { voices } of sections) {
    if (!palette.size) break;
    for (const voice of voices) {
      const key = voiceKey(voice);
      const color = palette.get(key);
      if (!color) continue;
      metadata += `<lyssna:voiceColor name="${escape(voice)}" color="${color}"/>`;
      palette.delete(key);
    }
  }
  metadata += amllMetadata(entries, meta);
  let readingOffset = 0;
  if (songwriters.length || readings.length) {
    metadata += '<iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal">';
    if (songwriters.length) {
      metadata += "<songwriters>";
      for (const name of songwriters) metadata += `<songwriter>${escape(name)}</songwriter>`;
      metadata += "</songwriters>";
    }
    if (readings.length) {
      metadata += "<transliterations><transliteration>";
      readingOffset = metadata.length;
      metadata += readings + "</transliteration></transliterations>";
    }
    metadata += "</iTunesMetadata>";
  }
  const duration = Math.max(end, meta.durationMs ?? 0);
  const timing = wordTimed ? "Word" : paragraphs.length ? "Line" : "None";
  const prefix = `${documentStart(directional)} xmlns:amll="http://www.example.com/ns/amll" xmlns:itunes="http://music.apple.com/lyric-ttml-internal"${lyssna ? ` xmlns:lyssna="${LYSSNA_NS}"` : ""} itunes:timing="${timing}"><head><metadata>`;
  const head = `${prefix}${metadata}</metadata></head><body dur="${formatTime(duration)}">`;
  const xml = head + body + "</body></tt>";
  if (cache) shareDocument(cache, xml, head.length, prefix.length + readingOffset);
  return xml;
}

// Use slices of the latest document for both changed and unchanged rows.
// Keeping older slices could retain a whole previous document per row.
function shareDocument(cache: RenderedParagraph[], xml: string, body: number, reading: number) {
  for (const part of cache) {
    const start = body + part.bodyOffset;
    part.xml = xml.slice(start, start + part.xml.length);
    if (part.reading) {
      part.reading = xml.slice(reading, reading + part.reading.length);
      reading += part.reading.length;
    }
  }
}

export function fileName(meta: SongMeta): string {
  const base = [meta.name, meta.artists.join(", ")]
    .filter(Boolean)
    .join(" - ")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 120);
  return `${base || "lyrics"}.ttml`;
}
