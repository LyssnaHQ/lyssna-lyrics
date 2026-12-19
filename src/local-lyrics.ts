import type { Line, Lyrics, Word } from "./lyssna/types";
import type { TransferLyrics } from "./lyssna/transfer-format";
import { fromLrc } from "./lrc";
import { normalizeSongPart, voicesOf, voiceStyle } from "./creator/song-parts";
import { colorsForSection, LYSSNA_NS as lyssnaNamespace, validVoiceColor, voiceKey } from "./creator/voice-palette";
import { spotifySongKey, spotifySongUri } from "./spotify-song";

export const lyricsChanged = "lyssna-lyrics:lyrics";
export type LoadMode = "persistent" | "temporary" | "session";
const session = new Map<string, TransferLyrics>();
let temporary: TransferLyrics | undefined;
let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lyssna-lyrics-local", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("ttml", { keyPath: "uri" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(request.error); };
  });
}

async function read<T>(get: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = get(db.transaction("ttml").objectStore("ttml"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function write(change: (store: IDBObjectStore) => void) {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("ttml", "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Could not save lyrics."));
    change(transaction.objectStore("ttml"));
  });
}

function timestamp(value: string | null): number | undefined {
  value = value?.trim() || null;
  if (!value) return;
  const unit = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(value);
  if (unit) {
    const factors = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };
    const time = Number(unit[1]) * factors[(unit[2] as keyof typeof factors) || "s"];
    return time <= 604_800_000 ? Math.round(time) : undefined;
  }
  const clock = /^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(value);
  if (clock) {
    const time = (Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3])) * 1000;
    return time <= 604_800_000 ? Math.round(time) : undefined;
  }
}

const attribute = (element: Element, name: string) => Array.from(element.attributes).find((attribute) => attribute.localName === name)?.value;
const role = (element: Element) => attribute(element, "role") ?? "";

export function replaceLocalTtmlWords(text: string, edits: { start: number; end: number; before: string; after: string }[], lowerSections = false) {
  const xml = new DOMParser().parseFromString(text, "application/xml");
  const body = xml.getElementsByTagNameNS("*", "body")[0];
  if (!body) return;
  const spans = Array.from(body.getElementsByTagNameNS("*", "span")).filter(span => !span.childElementCount);
  for (const edit of edits) {
    const matches = spans.filter(span => span.textContent?.trim() === edit.before &&
      timestamp(span.getAttribute("begin")) === edit.start && timestamp(span.getAttribute("end")) === edit.end);
    if (matches.length !== 1) return;
    const span = matches[0];
    spans.splice(spans.indexOf(span), 1);
    span.textContent = span.textContent!.replace(edit.before, () => edit.after);
  }
  if (lowerSections) {
    for (const section of body.getElementsByTagNameNS("*", "div")) {
      for (const attr of section.attributes) {
        if (attr.localName === "songPart" || attr.localName === "song-part") attr.value = attr.value.toLowerCase();
      }
    }
  }
  return new XMLSerializer().serializeToString(xml);
}

export function preserveLocalTtmlBounds(original: string, rewritten: string) {
  const parser = new DOMParser();
  const source = parser.parseFromString(original, "application/xml").getElementsByTagNameNS("*", "body")[0];
  const xml = parser.parseFromString(rewritten, "application/xml");
  const body = xml.getElementsByTagNameNS("*", "body")[0];
  if (!source || !body) return rewritten;
  const wordTimes = (paragraph: Element) => Array.from(paragraph.querySelectorAll("span[begin][end]"), span => [
    timestamp(span.getAttribute("begin")), timestamp(span.getAttribute("end")),
  ]).flat().join(",");
  const sourceBounds = new Map<string, Element | null>();
  for (const paragraph of source.getElementsByTagNameNS("*", "p")) {
    const key = wordTimes(paragraph);
    if (key) sourceBounds.set(key, sourceBounds.has(key) ? null : paragraph);
  }
  const paragraphs = Array.from(body.getElementsByTagNameNS("*", "p"));
  const updatedSections = new Set<Element>();
  for (const paragraph of paragraphs) {
    const previous = sourceBounds.get(wordTimes(paragraph));
    if (!previous) continue;
    for (const attribute of ["begin", "end"]) {
      const value = previous.getAttribute(attribute);
      if (value === null || timestamp(value) === undefined || timestamp(value) === timestamp(paragraph.getAttribute(attribute))) continue;
      paragraph.setAttribute(attribute, value);
      if (paragraph.parentElement) updatedSections.add(paragraph.parentElement);
    }
  }
  for (const section of updatedSections) {
    const bounds = (attribute: string) => Array.from(section.children, paragraph => timestamp(paragraph.getAttribute(attribute))!);
    section.setAttribute("begin", `${Math.min(...bounds("begin"))}ms`);
    section.setAttribute("end", `${Math.max(...bounds("end"))}ms`);
  }
  const duration = source.getAttribute("dur");
  const durationMs = timestamp(duration);
  if (duration !== null && durationMs !== undefined &&
      paragraphs.every(paragraph => (timestamp(paragraph.getAttribute("end")) ?? Infinity) <= durationMs)) {
    body.setAttribute("dur", duration);
  }
  return new XMLSerializer().serializeToString(xml);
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
  const covered = new Set<number>();
  for (const piece of pieces) {
    const index = words.findIndex(word => piece.start_ms + 1 >= word.start_ms &&
      piece.start_ms < Math.max(word.end_ms, word.start_ms + 1));
    if (index < 0) return;
    covered.add(index);
  }
  const missing = words.filter((_, index) => !covered.has(index));
  if (missing.some(word => /[^\x00-\x7f]/.test(word.text.replace(/[^\p{L}]/gu, "")))) return;
  const sorted = [...pieces, ...missing].sort((a, b) => a.start_ms - b.start_ms);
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

function lyricLine(element: Element, start: number, end: number, background: boolean, opposite: boolean,
  useWordTiming: boolean, voiceOf: (agent?: string, name?: string | null) => Word["sung_by"], agent?: string, inheritedVoice?: string | null) {
  let text = "";
  let translation = "";
  let translationWords: Word[] | undefined;
  let romanization = "";
  let reading: Word[] | undefined;
  const lineVoice = element.getAttributeNS(lyssnaNamespace, "voice") ?? inheritedVoice;
  const words: Word[] = [];
  function collect(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = (node.nodeValue ?? "").replace(/\s+/g, " ");
      text += value;
      if (words.length) words[words.length - 1].text += value;
    } else if (node instanceof Element && role(node) !== "x-bg") {
      const annotation = role(node);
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
      if (begin !== undefined && node.localName === "span" && !node.querySelector("[begin]")) {
        const value = node.textContent ?? "";
        text += value;
        if (!useWordTiming) return;
        const wordAgent = attribute(node, "agent");
        const wordVoice = node.getAttributeNS(lyssnaNamespace, "voice");
        const sung_by = wordVoice || (wordAgent && wordAgent !== agent) ? voiceOf(wordAgent, wordVoice) : undefined;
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
  const voice = voiceOf(agent, lineVoice);
  const startAt = words[0]?.start_ms ?? start;
  const word = words[0];
  const wholeLineSpan = words.length === 1 && word.start_ms === start && word.end_ms === end &&
    word.text.trim() === text && !word.sung_by && (reading?.length ?? 0) < 2;
  const line: Line = {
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
  if (/<!DOCTYPE/i.test(text)) throw new Error("TTML document types are unsupported.");
  const xml = new DOMParser().parseFromString(text, "application/xml");
  const body = xml.getElementsByTagNameNS("*", "body")[0];
  if (xml.documentElement.localName !== "tt" || !body || xml.querySelector("parsererror")) {
    throw new Error("Choose a valid TTML lyrics file.");
  }
  const paragraphs = Array.from(body.getElementsByTagNameNS("*", "p"));
  const palette = new Map<string, string>();
  const metadata = xml.getElementsByTagNameNS("*", "head")[0]?.getElementsByTagNameNS("*", "metadata")[0];
  for (const entry of Array.from(metadata?.getElementsByTagNameNS(lyssnaNamespace, "voiceColor") ?? [])) {
    const name = entry.getAttribute("name")?.trim();
    const color = entry.getAttribute("color")?.trim();
    if (name && color && validVoiceColor(color)) palette.set(voiceKey(name), color.toLowerCase());
  }
  const declaredTiming = attribute(xml.documentElement, "timing")?.trim().toLowerCase();
  const useWordTiming = declaredTiming !== "line" && declaredTiming !== "none";
  const agents = Array.from(xml.getElementsByTagNameNS("*", "agent"));
  const lead = agents.find((agent) => attribute(agent, "type") === "person");
  const names = new Map(agents.map(agent => [
    attribute(agent, "id"), agent.getElementsByTagNameNS("*", "name")[0]?.textContent?.trim(),
  ]));
  const leadId = lead ? attribute(lead, "id") ?? "v1" : "v1";
  const annotations = new Map<string, { translation?: string; translationWords?: Word[]; romanization?: string; reading?: Word[] }>();
  for (const entry of Array.from(xml.getElementsByTagNameNS("*", "text"))) {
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
  let ttmlIndex = 0;
  const groups = paragraphs.map((element, index) => {
    const firstWord = element.querySelector("span[begin]");
    const start = timestamp(element.getAttribute("begin")) ?? timestamp(firstWord?.getAttribute("begin") ?? null) ?? 0;
    const next = paragraphs[index + 1]?.getAttribute("begin") ?? null;
    const duration = timestamp(element.getAttribute("dur"));
    const end = timestamp(element.getAttribute("end")) ?? (duration === undefined ? timestamp(next) ?? start + 2_000 : start + duration);
    const agent = attribute(element, "agent");
    const opposite = Boolean(agent && agent !== leadId && !agent.endsWith("000"));
    const section = element.closest("div");
    const singer = section && attribute(section, "singer");
    const voices = singer ? voicesOf(singer) : [];
    const voiceOf = (id?: string, name?: string | null): Word["sung_by"] => {
      if (voices.length < 2) return;
      const index = !name && id === "v1000" ? voices.findIndex(voice => voice.includes(" & "))
        : voices.findIndex(voice => voice.toLowerCase() === (name ?? names.get(id))?.toLowerCase());
      return voiceStyle(index);
    };
    const main = lyricLine(element, start, end, role(element) === "x-bg", opposite, useWordTiming, voiceOf, agent);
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
    const background = Array.from(element.getElementsByTagNameNS("*", "span"))
      .filter((vocal) => role(vocal) === "x-bg")
      .map((vocal) => lyricLine(vocal, timestamp(vocal.getAttribute("begin")) ?? start,
        timestamp(vocal.getAttribute("end")) ?? end, true, opposite, useWordTiming, voiceOf, attribute(vocal, "agent") ?? agent,
        element.getAttributeNS(lyssnaNamespace, "voice")));
    const result = [main, ...background].filter(({ line }) => line.text);
    if (result[0]?.line.background) result[0].line.standaloneBackground = true;
    for (const { line } of result) line.ttmlIndex = ttmlIndex++;
    const part = section && (attribute(section, "songPart") ?? attribute(section, "song-part"));
    if (result.length && section !== previousSection) {
      previousSection = section;
      if (part) {
        result[0].line.section = normalizeSongPart(part);
        if (singer) result[0].line.section_singer = singer;
        if (palette.size) result[0].line.voiceColors = colorsForSection(voices, palette);
      }
    }
    const timed = result.filter(({ line }) => line.words.length);
    const order = timed.length ? Math.min(...timed.map(({ line }) => line.words[0].start_ms)) : start;
    return { order, lines: result };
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
  const songwriters = Array.from(xml.getElementsByTagNameNS("*", "songwriter")).map((writer) => writer.textContent?.trim() ?? "").filter(Boolean).slice(0, 100);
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

export function listLocalLyrics(): Promise<TransferLyrics[]> {
  return read((store) => store.getAll());
}

function readImport(entry: TransferLyrics, duration: number) {
  if (entry.kind === "ttml") return parseLocalTtml(entry.text);
  if (entry.kind === "lrc") {
    const plain = entry.text.replace(/^\s*\[[a-z]+:[^\]\r\n]*\][\t ]*$/gim, "");
    const result = fromLrc("Imported LRC", entry.text, plain, duration);
    if (result) return result;
  }
  throw new Error("Choose a TTML or LRC file with lyric lines.");
}

export async function readLocalLyrics(trackId: string, duration: number) {
  const uri = spotifySongUri(trackId);
  const entry = (temporary?.uri === uri ? temporary : session.get(uri)) ??
    await read<TransferLyrics | undefined>((store) => store.get(uri));
  return entry && readImport(entry, duration);
}

export function hasActiveLyricImport(trackId: string) {
  const uri = spotifySongUri(trackId);
  return temporary?.uri === uri || session.has(uri);
}

export function hasTemporaryTtml(trackId?: string) {
  return !!trackId && temporary?.kind === "ttml" && temporary.uri === spotifySongUri(trackId);
}

function validateImport(entry: TransferLyrics) {
  if (!spotifySongKey(entry.uri) || new TextEncoder().encode(entry.text).length > 2_000_000) {
    throw new Error("Choose a TTML or LRC file under 2 MB for a Spotify track.");
  }
  readImport(entry, 0);
}

const notify = (uris: string[]) => window.dispatchEvent(new CustomEvent(lyricsChanged, {
  detail: uris.map(spotifySongKey),
}));

export function clearTemporaryLyrics(trackId?: string) {
  if (!trackId || temporary?.uri === spotifySongUri(trackId)) temporary = undefined;
}

export function keepTemporaryLyricsFor(trackId?: string) {
  if (temporary && (!trackId || temporary.uri !== spotifySongUri(trackId))) temporary = undefined;
}

export async function saveLocalLyrics(entries: TransferLyrics[]) {
  entries.forEach(validateImport);
  await write((store) => { for (const entry of entries) store.put(entry); });
  for (const entry of entries) {
    session.delete(entry.uri);
    if (temporary?.uri === entry.uri) temporary = undefined;
  }
  notify(entries.map(({ uri }) => uri));
}

export async function loadLocalLyrics(entry: TransferLyrics, mode: LoadMode) {
  if (mode === "persistent") return saveLocalLyrics([entry]);
  validateImport(entry);
  if (mode === "temporary") temporary = entry;
  else {
    session.set(entry.uri, entry);
    if (temporary?.uri === entry.uri) temporary = undefined;
  }
  notify([entry.uri]);
}

export async function removeLocalLyrics(uri: string, reset = false) {
  await write((store) => { store.delete(uri); });
  if (reset) {
    session.delete(uri);
    if (temporary?.uri === uri) temporary = undefined;
  }
  notify([uri]);
}

export function downloadTtml(entry: TransferLyrics) {
  const url = URL.createObjectURL(new Blob([entry.text], { type: entry.kind === "ttml" ? "application/ttml+xml" : "text/plain" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  const name = [entry.name || entry.uri, entry.artists].filter(Boolean).join(" - ");
  anchor.download = `${name.replace(/[<>:"/\\|?*]/g, "_")}.${entry.kind}`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
