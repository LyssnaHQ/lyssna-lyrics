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

export function untimedFormatTtml(lines: CreatorLine[]) {
  let body = "";
  for (const line of lines) {
    const text = escape(textOf(line));
    body += `<p${directionAttribute(line)}>${line.background ? `<span ttm:role="x-bg">${text}</span>` : text}</p>`;
  }
  return `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"${body.includes("tts:direction=") ? ' xmlns:tts="http://www.w3.org/ns/ttml#styling"' : ""}><body><div>${body}</div></body></tt>`;
}

export function ttmlParagraphs(lines: CreatorLine[]) {
  type Paragraph = {
    lead?: CreatorLine;
    backgrounds: { line: CreatorLine; start: number; end: number }[];
    begin: number;
    finish: number;
    section?: SongSection;
  };
  const paragraphs: Paragraph[] = [];
  let section: SongSection | undefined;
  let wordTimed = false;
  for (const line of lines) {
    section = sectionFrom(line) ?? section;
    const span = lineSpan(line, true);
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

/** Apple-style TTML with line timing or authored word spans. */
export function toTtml(
  lines: CreatorLine[],
  meta: SongMeta,
  entries: MetaEntry[] = defaultMetadata(meta),
): string {
  const { paragraphs, wordTimed } = ttmlParagraphs(lines);
  let voices: string[] = [];
  const opposite = lines.some((line) => line.opposite);
  let end = 0;
  const readings: string[] = [];
  const sections: {
    section?: SongSection;
    begin: number;
    end: number;
    ps: string[];
  }[] = [];
  paragraphs.forEach((paragraph, index) => {
    const first = paragraph.lead ?? paragraph.backgrounds[0].line;
    const { begin, finish } = paragraph;
    end = Math.max(end, finish);
    if (paragraph.section)
      voices = paragraph.section.singer ? voicesOf(paragraph.section.singer) : [];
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
        if (wordRoman) readings.push(`<text for="L${index + 1}">${spans(line, true)}</text>`);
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
    const p = `<p${directionAttribute(first)} begin="${formatTime(begin)}" end="${formatTime(finish)}" ttm:agent="${agent}"${lineVoice ? ` lyssna:voice="${escape(lineVoice)}"` : ""} itunes:key="L${index + 1}">${lead}${backgrounds}</p>`;
    const last = sections.at(-1);
    if (!last || paragraph.section)
      sections.push({
        section: paragraph.section,
        begin,
        end: finish,
        ps: [p],
      });
    else {
      last.end = Math.max(last.end, finish);
      last.ps.push(p);
    }
  });
  // Apple's attribute is itunes:songPart. Spicy Lyrics drops every line of
  // a section marked Instrumental, so sung lines never carry that mark.
  const body = sections.length
    ? sections
        .map(
          ({ section, begin, end, ps }) =>
            `<div begin="${formatTime(begin)}" end="${formatTime(end)}"${section && section.part.toLowerCase() !== "instrumental" ? ` itunes:songPart="${escape(section.part)}"` : ""}${section?.singer ? ` lyssna:singer="${escape(section.singer)}"` : ""}>${ps.join("")}</div>`,
        )
        .join("")
    : `<div begin="${formatTime(0)}" end="${formatTime(0)}"></div>`;
  const songwriters = songwriterNames(entries) ?? [];
  const palette = voicePalette(lines);
  const colorEntries: string[] = [];
  for (const { section } of sections) {
    if (!palette.size) break;
    if (!section?.singer) continue;
    for (const voice of voicesOf(section.singer)) {
      const key = voiceKey(voice);
      const color = palette.get(key);
      if (!color) continue;
      colorEntries.push(`<lyssna:voiceColor name="${escape(voice)}" color="${color}"/>`);
      palette.delete(key);
    }
  }
  const metadata = [
    ...(opposite ? ["v1", "v2"] : ["v1"])
      .map(
        (agent) =>
          `<ttm:agent type="${agent === "v1" ? "person" : "other"}" xml:id="${agent}"></ttm:agent>`,
      ),
    ...colorEntries,
    ...[
      ...entries.filter((entry) => !RESERVED_META_KEYS.includes(entry.key.trim())),
      { key: "album", values: meta.album ? [meta.album] : [] },
      { key: "spotifyId", values: meta.spotifyId ? [meta.spotifyId] : [] },
    ]
      .filter((entry) => entry.key.trim() && entry.key !== "songwriters")
      .flatMap((entry) =>
        filled(entry.values).map(
          (value) =>
            `<amll:meta key="${escape(entry.key.trim())}" value="${escape(value)}"/>`,
        ),
      ),
    songwriters.length || readings.length
      ? `<iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal">${
          songwriters.length
            ? `<songwriters>${songwriters.map((name) => `<songwriter>${escape(name)}</songwriter>`).join("")}</songwriters>`
            : ""
        }${
          readings.length
            ? `<transliterations><transliteration>${readings.join("")}</transliteration></transliterations>`
            : ""
        }</iTunesMetadata>`
      : "",
  ].join("");
  const duration = Math.max(end, meta.durationMs ?? 0);
  const timing = wordTimed ? "Word" : paragraphs.length ? "Line" : "None";
  return `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"${body.includes("tts:direction=") ? ' xmlns:tts="http://www.w3.org/ns/ttml#styling"' : ""} xmlns:amll="http://www.example.com/ns/amll" xmlns:itunes="http://music.apple.com/lyric-ttml-internal"${lines.some((line) => line.part && line.singer) || readings.some((reading) => reading.includes("lyssna:pieces")) || body.includes("lyssna:voice") ? ` xmlns:lyssna="${LYSSNA_NS}"` : ""} itunes:timing="${timing}"><head><metadata>${metadata}</metadata></head><body dur="${formatTime(duration)}">${body}</body></tt>`;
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
