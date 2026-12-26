import { LYSSNA_NS, voiceKey, voicePalette } from "./voice-palette";
import { voicesOf, type SongSection } from "./song-parts";
import {
  defaultMetadata, filled, formatTime, hasWordRoman, lineDirection, lineReading,
  lineSpan, lineTimingOnly, readingSpaced, RESERVED_META_KEYS, romanPieces,
  sectionFrom, songwriterNames, textOf,
  type CreatorLine, type CreatorUnit, type MetaEntry, type SongMeta,
} from "./ttml-creator-model";

function directionAttribute(line: CreatorLine) {
  const direction = lineDirection(line);
  return line.direction || direction === "rtl" ? ` tts:direction="${direction}"` : "";
}

const escape = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function spans(
  line: CreatorLine,
  roman = false,
  voiceOf?: (unit: CreatorUnit) => string | undefined,
): string {
  let result = "";
  let index = 0;
  for (const unit of line.units) {
    const { start, end } = unit;
    if (start === undefined || end === undefined) continue;
    const spaced = roman ? readingSpaced(unit, index) : index > 0 && !unit.joined;
    if (spaced) result += " ";
    index++;

    const voice = voiceOf?.(unit);
    let attributes = voice ? ` lyssna:voice="${escape(voice)}"` : "";
    let text = unit.text;
    if (roman) {
      // Readers match one span per word. Preserve finer timings in Lyssna attributes.
      const pieces = romanPieces(unit);
      const parts = pieces.map(piece => piece.text);
      text = parts.join("");
      if (parts.length > 1) {
        const starts = pieces.slice(1).map(piece => formatTime(piece.start));
        attributes += ` lyssna:pieces="${escape(parts.join("|"))}" lyssna:starts="${starts.join(" ")}"`;
      }
    }
    result += `<span begin="${formatTime(start)}" end="${formatTime(Math.max(start, end))}"${attributes}>${escape(text)}</span>`;
  }
  return result;
}

function extras(line: CreatorLine): string {
  const romanization = lineTimingOnly(line) ? lineReading(line) : !hasWordRoman(line) ? line.romanization : undefined;
  return [
    line.translation &&
      `<span ttm:role="x-translation">${escape(line.translation)}</span>`,
    romanization && `<span ttm:role="x-roman">${escape(romanization)}</span>`,
  ]
    .filter(Boolean)
    .join("");
}

export function untimedFormatTtml(lines: CreatorLine[]) {
  const body = lines.map(line => {
    const text = escape(textOf(line));
    return `<p${directionAttribute(line)}>${line.background ? `<span ttm:role="x-bg">${text}</span>` : text}</p>`;
  }).join("");
  return `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"${body.includes("tts:direction=") ? ' xmlns:tts="http://www.w3.org/ns/ttml#styling"' : ""}><body><div>${body}</div></body></tt>`;
}

export function ttmlParagraphs(lines: CreatorLine[]) {
  type Paragraph = {
    lead?: CreatorLine;
    backgrounds: CreatorLine[];
    section?: SongSection;
  };
  const paragraphs: Paragraph[] = [];
  const timing = new Map<CreatorLine, NonNullable<ReturnType<typeof lineSpan>>>();
  let section: SongSection | undefined;
  let wordTimed = false;
  for (const line of lines) {
    section = sectionFrom(line) ?? section;
    const span = lineSpan(line, true);
    if (!span) continue;
    timing.set(line, span);
    wordTimed ||= !lineTimingOnly(line);
    const last = paragraphs.at(-1);
    const leadTiming = last?.lead && lineTimingOnly(last.lead);
    const fitsLead = !leadTiming || (span.start >= leadTiming.start && span.end <= leadTiming.end);
    if (line.background && last && !section && fitsLead) last.backgrounds.push(line);
    else if (line.background) paragraphs.push({ backgrounds: [line], section });
    else paragraphs.push({ lead: line, backgrounds: [], section });
    section = undefined;
  }
  return { paragraphs, wordTimed, timing };
}

/** Apple-style TTML with line timing or authored word spans. */
export function toTtml(
  lines: CreatorLine[],
  meta: SongMeta,
  entries: MetaEntry[] = defaultMetadata(meta),
): string {
  const { paragraphs, wordTimed, timing: spansByLine } = ttmlParagraphs(lines);
  // Each artist the sections name gets a voice of their own, in order;
  // voices that are groups ("A & B") share v1000, Apple's group voice.
  const used = new Set<string>(["v1"]);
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
    const first = paragraph.lead ?? paragraph.backgrounds[0];
    const firstSpan = spansByLine.get(first)!;
    let begin = firstSpan.start;
    let finish = firstSpan.end;
    for (const background of paragraph.backgrounds) {
      const span = spansByLine.get(background)!;
      begin = Math.min(begin, span.start);
      finish = Math.max(finish, span.end);
    }
    end = Math.max(end, finish);
    if (paragraph.section)
      voices = paragraph.section.singer ? voicesOf(paragraph.section.singer) : [];
    // Who sings is Lyssna's own detail, so other readers see only the
    // lead and second-singer sides the draft marks.
    const agent = first.opposite ? "v2" : "v1";
    used.add(agent);
    // In the editor every line defaults to the first section singer. In TTML
    // a background span inherits the paragraph voice and words inherit their line.
    const voiceForLine = (line: CreatorLine) => {
      if (voices.length < 2) return;
      return line.sungBy && voices.includes(line.sungBy) ? line.sungBy : voices[0];
    };
    const lineVoice = voiceForLine(first);
    const lineText = (line: CreatorLine, voice: string | undefined) =>
      lineTimingOnly(line) ? escape(textOf(line)) : spans(line, false, ({ sungBy }) =>
        voice && sungBy && sungBy !== voice && voices.includes(sungBy) ? sungBy : undefined);
    if (paragraph.lead && !lineTimingOnly(paragraph.lead) && hasWordRoman(paragraph.lead))
      readings.push(
        `<text for="L${index + 1}">${spans(paragraph.lead, true)}</text>`,
      );
    const lead = paragraph.lead ? lineText(paragraph.lead, lineVoice) + extras(paragraph.lead) : "";
    const backgrounds = paragraph.backgrounds
      .map((line) => {
        const span = spansByLine.get(line)!;
        const voice = voiceForLine(line);
        const override = voice && voice !== lineVoice ? ` lyssna:voice="${escape(voice)}"` : "";
        return `<span ttm:role="x-bg"${directionAttribute(line)} begin="${formatTime(span.start)}" end="${formatTime(span.end)}"${override}>${lineText(line, voice)}</span>`;
      })
      .join("");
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
    ...[...used, ...(opposite ? ["v2"] : [])]
      .filter((agent, index, all) => all.indexOf(agent) === index)
      .sort()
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
