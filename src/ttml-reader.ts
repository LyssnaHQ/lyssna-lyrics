import { readTtmlDocument, timestamp, ttmlElements } from "./ttml-document";
import type { Line, Lyrics, Word } from "./lyssna/types";
import { normalizeSongPart, voicesOf, voiceStyle } from "./creator/song-parts";
import { colorsForSection, LYSSNA_NS as lyssnaNamespace, validVoiceColor, voiceKey } from "./creator/voice-palette";

// TTML producers use different prefixes. Keep the first matching local name.
function attribute(element: Element, name: string) {
  const attributes = element.attributes;
  for (let i = 0, count = attributes.length; i < count; i++) {
    const attr = attributes[i];
    if (attr.localName === name) return attr.value;
  }
}

function readingWords(element: Element): Word[] {
  const words: Word[] = [];
  let space = false;
  for (const node of element.childNodes) {
    if (!(node instanceof Element)) {
      space ||= /\s/.test(node.textContent ?? "");
      continue;
    }
    const start = timestamp(node.getAttribute("begin"));
    const end = timestamp(node.getAttribute("end"));
    const text = node.textContent ?? "";
    if (start === undefined || end === undefined || end < start || !text.trim()) continue;
    const parts = node.getAttributeNS(lyssnaNamespace, "pieces")?.split("|").filter(Boolean);
    const starts = node.getAttributeNS(lyssnaNamespace, "starts")?.trim().split(/\s+/).map(timestamp);
    const edges = [start, ...(starts ?? []), end];
    const prefix = space && words.length && !/^\s/.test(text) ? " " : "";
    if (parts && edges.length === parts.length + 1 &&
      edges.every((edge, index) => edge !== undefined && (!index || edge >= edges[index - 1]!))) {
      parts.forEach((part, index) => words.push({
        text: index === 0 ? prefix + part : part, start_ms: edges[index]!, end_ms: edges[index + 1]!,
      }));
    } else words.push({ text: prefix + text, start_ms: start, end_ms: end });
    space = /\s$/.test(text);
  }
  return words;
}

function timedReadings(words: Word[], pieces: Word[]) {
  if (!pieces.length) return;
  // A piece can overlap several words. Keep the first match in source
  // order, skipping only an expired prefix as the reading moves forward.
  const covered = new Uint8Array(words.length);
  let first = 0;
  const byTime = (a: Word, b: Word) => a.start_ms - b.start_ms;
  const sorted = pieces.slice();
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start_ms < sorted[i - 1].start_ms) {
      sorted.sort(byTime);
      break;
    }
  }
  for (const { start_ms: time } of sorted) {
    let index = first;
    for (; index < words.length; index++) {
      const word = words[index];
      if (time + 1 < word.start_ms) continue;
      if (time < Math.max(word.end_ms, word.start_ms + 1)) break;
      if (first === index) first++;
    }
    if (index === words.length) return;
    covered[index] = 1;
  }
  for (let i = 0; i < words.length; i++) {
    if (covered[i]) continue;
    if (/(?=[^\x00-\x7f])\p{L}/u.test(words[i].text)) return;
    sorted.push(words[i]);
  }
  if (sorted.length !== pieces.length) sorted.sort(byTime);
  sorted[0] = { ...sorted[0], text: sorted[0].text.trimStart() };
  return sorted;
}

function backgroundWrapper(text: string) {
  const pair = ["()", "[]", "（）", "［］"].find(([first, last]) => text.startsWith(first) && text.endsWith(last));
  if (!pair) return;
  const [first, last] = pair;
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    if (text[index] === first) depth++;
    else if (text[index] === last) {
      depth--;
      if (depth === 0 && index !== text.length - 1) return;
    }
  }
  if (depth === 0) return { first, last };
}

type LineContext = {
  opposite: boolean;
  useWordTiming: boolean;
  role: (node: Element) => string;
  voiceOf?: (agent?: string, name?: string | null) => Word["sung_by"];
};

function lyricLine(element: Element, start: number, end: number, background: boolean,
  { opposite, useWordTiming, role, voiceOf }: LineContext, agent?: string, inheritedVoice?: string | null) {
  let text = "";
  let translation = "";
  let translationWords: Word[] | undefined;
  let romanization = "";
  let reading: Word[] | undefined;
  const words: Word[] = [];
  function collect(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = (node.nodeValue ?? "").replace(/\s+/g, " ");
      text += value;
      if (words.length) words[words.length - 1].text += value;
    } else if (node instanceof Element) {
      const annotation = role(node);
      if (annotation === "x-bg") return;
      if (annotation.includes("translation") && !annotation.includes("transliteration")) {
        translation = node.textContent?.trim() ?? "";
        translationWords = readingWords(node);
        return;
      }
      if (annotation.includes("roman") || annotation.includes("transliteration")) {
        romanization = node.textContent?.trim() ?? "";
        reading = readingWords(node);
        return;
      }
      const begin = timestamp(node.getAttribute("begin"));
      if (begin !== undefined && node.localName === "span" && (!node.childElementCount || !node.querySelector("[begin]"))) {
        const value = node.textContent ?? "";
        text += value;
        if (!useWordTiming) return;
        let sung_by: Word["sung_by"];
        if (voiceOf) {
          const wordAgent = attribute(node, "agent");
          const wordVoice = node.getAttributeNS(lyssnaNamespace, "voice");
          if (wordVoice || (wordAgent && wordAgent !== agent)) sung_by = voiceOf(wordAgent, wordVoice);
        }
        words.push({ text: value, start_ms: begin, end_ms: Math.max(begin, timestamp(node.getAttribute("end")) ?? end),
          ...(sung_by && { sung_by }) });
      } else if (node.localName === "br") {
        text += " ";
        if (words.length) words[words.length - 1].text += " ";
      } else node.childNodes.forEach(collect);
    }
  }
  element.childNodes.forEach(collect);
  text = text.trim();
  if (background) {
    const wrapper = backgroundWrapper(text);
    if (wrapper) {
      text = text.slice(1, -1).trim();
      const first = words.find((word) => word.text.trim());
      const last = words.findLast((word) => word.text.trim());
      if (first?.text.trimStart().startsWith(wrapper.first)) first.text = first.text.trimStart().slice(1);
      if (last?.text.trimEnd().endsWith(wrapper.last)) last.text = last.text.trimEnd().slice(0, -1);
    }
    if (backgroundWrapper(romanization)) romanization = romanization.slice(1, -1).trim();
  }
  const voice = voiceOf?.(agent, element.getAttributeNS(lyssnaNamespace, "voice") ?? inheritedVoice);
  const startAt = words[0]?.start_ms ?? start;
  const word = words[0];
  const wholeLineSpan = words.length === 1 && word.start_ms === start && word.end_ms === end &&
    word.text.trim() === text && !word.sung_by && (reading?.length ?? 0) < 2;
  const direction = attribute(element, "direction") ?? (element.parentElement && attribute(element.parentElement, "direction"));
  const line: Line = {
    ...(direction === "rtl" || direction === "ltr" ? { direction } : {}),
    text, words: background ? words.filter((word) => word.text.trim()) : words,
    start_ms: startAt, end_ms: Math.max(startAt, end, words.at(-1)?.end_ms ?? 0),
    background, opposite, translation, romanization,
    ...(translationWords?.length && { translation_words: translationWords }),
    ...(useWordTiming && reading?.length && { romanization_words: timedReadings(words, reading) }),
    ...(voice && voice !== "first" && { sung_by: voice }),
  };
  return { line, wholeLineSpan };
}

export function parseLocalTtml(text: string, recordingDuration?: number): Lyrics {
  const xml = readTtmlDocument(text);
  const body = xml.getElementsByTagNameNS("*", "body")[0];
  if (!body) throw new Error("Choose a valid TTML lyrics file.");
  const paragraphs = ttmlElements(body, "p");
  const palette = new Map<string, string>();
  const metadata = xml.getElementsByTagNameNS("*", "head")[0]?.getElementsByTagNameNS("*", "metadata")[0];
  for (const entry of metadata ? ttmlElements(metadata, "voiceColor", lyssnaNamespace) : []) {
    const name = entry.getAttribute("name")?.trim();
    const color = entry.getAttribute("color")?.trim();
    if (name && color && validVoiceColor(color)) palette.set(voiceKey(name), color.toLowerCase());
  }
  const declaredTiming = attribute(xml.documentElement, "timing")?.trim().toLowerCase();
  const useWordTiming = declaredTiming !== "line" && declaredTiming !== "none";
  // Prefixes vary, but an XML role attribute always has a literal local name.
  const hasRoles = text.includes("role");
  const role = (element: Element) => hasRoles ? attribute(element, "role") ?? "" : "";
  const agents = ttmlElements(xml, "agent");
  const lead = agents.find((agent) => attribute(agent, "type") === "person");
  const names = new Map(agents.map(agent => [
    attribute(agent, "id"), agent.getElementsByTagNameNS("*", "name")[0]?.textContent?.trim(),
  ]));
  const leadId = lead ? attribute(lead, "id") ?? "v1" : "v1";
  const annotations = new Map<string, { translation?: string; translationWords?: Word[]; romanization?: string; reading?: Word[] }>();
  for (const entry of ttmlElements(xml, "text")) {
    const key = attribute(entry, "for");
    const kind = entry.parentElement?.localName;
    if (!key || (kind !== "translation" && kind !== "transliteration")) continue;
    const data = annotations.get(key) ?? {};
    data[kind === "translation" ? "translation" : "romanization"] = entry.textContent?.trim() ?? "";
    if (kind === "transliteration") data.reading = readingWords(entry);
    else data.translationWords = readingWords(entry);
    annotations.set(key, data);
  }
  let previousSection: Element | null = null;
  let voiceSection: Element | null = null;
  let singer: string | undefined;
  let voices: string[] = [];
  let ttmlIndex = 0;
  const groups = paragraphs.map((element, index) => {
    const start = timestamp(element.getAttribute("begin")) ??
      timestamp(element.querySelector("span[begin]")?.getAttribute("begin") ?? null) ?? 0;
    const next = paragraphs[index + 1]?.getAttribute("begin") ?? null;
    const duration = timestamp(element.getAttribute("dur"));
    const end = timestamp(element.getAttribute("end")) ?? (duration === undefined ? timestamp(next) ?? start + 2_000 : start + duration);
    const agent = attribute(element, "agent");
    const opposite = Boolean(agent && agent !== leadId && !agent.endsWith("000"));
    const section = element.closest("div");
    if (section !== voiceSection) {
      voiceSection = section;
      singer = section ? attribute(section, "singer") : undefined;
      voices = singer ? voicesOf(singer) : [];
    }
    const voiceOf: LineContext["voiceOf"] = voices.length < 2 ? undefined : (id, name) => {
      const index = !name && id === "v1000" ? voices.findIndex(voice => voice.includes(" & "))
        : voices.findIndex(voice => voice.toLowerCase() === (name ?? names.get(id))?.toLowerCase());
      return voiceStyle(index);
    };
    const context = { opposite, useWordTiming, role, voiceOf };
    const main = lyricLine(element, start, end, role(element) === "x-bg", context, agent);
    const data = annotations.get(attribute(element, "key") ?? "");
    if (!main.line.translation && data?.translation) {
      main.line.translation = data.translation;
      if (data.translationWords?.length) main.line.translation_words = data.translationWords;
    }
    main.line.romanization ||= data?.romanization ?? "";
    if (useWordTiming && !main.line.romanization_words?.length && data?.reading?.length) {
      main.line.romanization_words = timedReadings(main.line.words, data.reading);
      if (data.reading.length > 1) main.wholeLineSpan = false;
    }
    const result = main.line.text ? [main] : [];
    if (hasRoles) {
      const spans = element.getElementsByTagNameNS("*", "span");
      for (let i = 0, count = spans.length; i < count; i++) {
        const vocal = spans[i];
        if (role(vocal) !== "x-bg") continue;
        const background = lyricLine(vocal, timestamp(vocal.getAttribute("begin")) ?? start,
          timestamp(vocal.getAttribute("end")) ?? end, true, context,
          attribute(vocal, "agent") ?? agent, element.getAttributeNS(lyssnaNamespace, "voice"));
        if (background.line.text) result.push(background);
      }
    }
    if (result[0]?.line.background) result[0].line.standaloneBackground = true;
    let order: number | undefined;
    for (const { line } of result) {
      line.ttmlIndex = ttmlIndex++;
      if (line.words.length) order = Math.min(order ?? Infinity, line.words[0].start_ms);
    }
    if (result.length && section !== previousSection) {
      const part = section && (attribute(section, "songPart") ?? attribute(section, "song-part"));
      previousSection = section;
      if (part) {
        result[0].line.section = normalizeSongPart(part);
        if (singer) result[0].line.section_singer = singer;
        if (palette.size) result[0].line.voiceColors = colorsForSection(voices, palette);
      }
    }
    return { order: order ?? start, lines: result };
  });
  const vocals = groups.sort((a, b) => a.order - b.order).flatMap(group => group.lines);
  // Older exports could declare Word timing while wrapping every line in its own span.
  const wholeLinesOnly = vocals.every(({ line, wholeLineSpan }) => !line.words.length || wholeLineSpan) &&
    vocals.some(({ line, wholeLineSpan }) => wholeLineSpan && /\s/u.test(line.text));
  const lines = vocals.map(({ line }) => wholeLinesOnly ? { ...line, words: [], romanization_words: undefined } : line);
  if (!lines.length) throw new Error("No lyric lines found in this TTML file.");
  const bodyDuration = recordingDuration ? timestamp(body.getAttribute("dur")) : undefined;
  if (recordingDuration && bodyDuration !== undefined) {
    // Some Apple Music files declare a body duration that ends before the lyrics do.
    const lyricsEnd = lines.reduce((latest, line) => Math.max(latest, line.end_ms), bodyDuration);
    if (Math.abs(lyricsEnd - recordingDuration) > 10_000) {
      throw new RangeError("This TTML is timed to a different recording.");
    }
  }
  const synced = declaredTiming !== "none" &&
    paragraphs.some((line) => line.hasAttribute("begin") || line.querySelector("[begin]"));
  const timing_kind = !synced ? "static" : lines.some((line) => line.words.length) ? "word" : "line";
  const songwriters = ttmlElements(xml, "songwriter").map((writer) => writer.textContent?.trim() ?? "").filter(Boolean).slice(0, 100);
  const modelTimed = xml.documentElement.getAttributeNS("http://lrc.red/lyric-ttml-internal", "byModel") === "true";
  return { lines, songwriters, source: "Imported TTML", synced, timing_kind, instrumental: false,
    ...(modelTimed && { timing_by_model: true }) };
}

export function ttmlLinesInSourceOrder(lines: Line[]): Line[] {
  if (lines.every((line, index) => line.ttmlIndex === undefined || line.ttmlIndex === index)) return lines;
  let position = -1;
  // Generated backing vocals follow their source line and have no index of their own.
  return lines.map((line) => {
    position = line.ttmlIndex ?? position;
    return { line, position };
  }).sort((a, b) => a.position - b.position).map(({ line }) => line);
}
