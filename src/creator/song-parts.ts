import { collapseWhitespace } from "../whitespace";
import type { CreatorLine } from "./ttml-creator-model";
import parts from "./song-part-names.packed.json";

/**
 * The section headers in Genius's song sections guide, each with the names
 * Genius's headers-in-other-languages page gives it. A tag in any of them
 * is saved under the English name, as Apple Music's TTML does. Pre-Drop
 * and Post-Drop are not in the guide but are common on Genius's pages, so
 * they count too.
 */
let names: Map<string, string> | undefined;
function partNames() {
  if (names) return names;
  names = new Map();
  for (const [name, aliases] of Object.entries(parts)) {
    const key = name.toLowerCase();
    if (!names.has(key)) names.set(key, name);
    if (!aliases) continue;
    for (const alias of aliases.split("|"))
      if (!names.has(alias)) names.set(alias, name);
  }
  return names;
}

/** The Genius section a header names, like "Verse" for "Verso 2: Ana",
 *  or undefined for anything else. */
export function songPart(header: string): string | undefined {
  return songSection(header)?.part;
}

// Genius writes "[Verse 1: Nicki Minaj]"; "[Verse 1 - Nicki Minaj]" works too.
const SINGER = /:| [-–—] /;

export interface SongSection {
  part: string;
  /** Who sings it, when the song has more than one artist. */
  singer?: string;
}

/** The section a header names, with who sings it when it says. */
export function songSection(header: string): SongSection | undefined {
  const separator = SINGER.exec(header);
  const title = header.slice(0, separator?.index);
  const text = collapseWhitespace(title.replace(/\(.*?\)/g, " ").replace(/\s\d+$/, ""));
  const part = partNames().get(text.toLowerCase()) ?? hyphenatedParts.get(songPartKey(text));
  if (!part) return;
  const singer = separator
    ? collapseWhitespace(header.slice(separator.index + separator[0].length)).slice(0, 80)
    : "";
  return singer ? { part, singer } : { part };
}

/** How a section reads: "Verse - Nicki Minaj". */
export const sectionLabel = (section: SongSection) =>
  section.singer ? `${section.part} - ${section.singer}` : section.part;

// The standalone companion supplies just the keys at build time. Direct
// users of the aliases still pull in the complete dictionary.
export const SONG_PARTS = (import.meta.env.LYSSNA_SONG_PARTS as string[] | undefined) ?? Object.keys(parts);

export const songPartKey = (text: string) => text.toLowerCase().replace(/[\s\p{Dash_Punctuation}]+/gu, "");
const hyphenatedParts = new Map(SONG_PARTS.filter(part => part.includes("-")).map(part => [songPartKey(part), part]));

export function normalizeSongPart(part: string): string {
  const text = part.trim();
  const number = /\d+$/.exec(text);
  const name = number ? text.slice(0, number.index) : text;
  const canonical = hyphenatedParts.get(songPartKey(name));
  if (!canonical) return part;
  return number ? `${canonical} ${number[0]}` : canonical;
}

const plainPartName = (text: string) => text.toLowerCase().replace(/[-–—\s]+/g, " ");
let bareParts: Map<string, string> | undefined;

export function bareSongPart(line: string): string | undefined {
  let name = line.trim();
  if (name.endsWith(":")) name = name.slice(0, -1).trimEnd();
  name = name.replace(/\s\d+$/, "").trimEnd();
  bareParts ??= new Map(SONG_PARTS.map(part => [plainPartName(part), part]));
  return bareParts.get(plainPartName(name)) ?? hyphenatedParts.get(songPartKey(name));
}

export const artistSeparator = /[,&]|\band\b/i;

/** "Kanye West, Kanye West & JAY-Z" as each artist once, in order. */
export function artistNames(singer: string) {
  if (!artistSeparator.test(singer)) {
    const name = singer.trim();
    return name ? [name] : [];
  }
  // Trim after splitting. Small lists rarely need a separate lookup table.
  const parts = singer.split(artistSeparator);
  const many = parts.length > 12 ? new Set<string>() : undefined;
  const names: string[] = [];
  for (const part of parts) {
    const name = part.trim();
    if (!name) continue;
    if (many) many.add(name);
    else if (!names.includes(name)) names.push(name);
  }
  if (many) return [...many];
  return names;
}

// In "A & B, C, D & E" only the last ampersand separates voices.
// A trailing comma closes an explicit group, including a lone shared voice.
export function voicesOf(singer: string): string[] {
  if (!singer.includes(",")) return artistNames(singer);
  const parts = singer.split(",");
  const last = parts.pop()!;
  const names: string[] = [];
  for (const part of parts) {
    const name = artistNames(part).join(" & ");
    if (name) names.push(name);
  }
  const final = artistNames(last);
  if (final.length > 1) names.push(final.slice(0, -1).join(" & "));
  if (final.length) names.push(final[final.length - 1]);
  return names;
}

export function singerList(voices: readonly string[]): string {
  if (voices.length === 2 && voices.every(name => !name.includes(" & "))) return voices.join(" & ");
  return voices.join(", ") + (voices.at(-1)?.includes(" & ") ? "," : "");
}

export const singerSeparator = (index: number, count: number) =>
  index === 0 ? "" : index === count - 1 ? " & " : ", ";

export function voiceStyle(index: number) {
  if (index < 0) return;
  return index < 3 ? (["first", "second", "third"] as const)[index] : `voice-${index + 1}` as const;
}

export function voiceStyleIndex(sungBy?: string): number | undefined {
  if (!sungBy) return undefined;
  if (sungBy === "first") return 0;
  if (sungBy === "second") return 1;
  if (sungBy === "third") return 2;
  const match = /^voice-(\d+)$/.exec(sungBy);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return parsed >= 1 ? parsed - 1 : undefined;
}

/** The section a line sits in: the nearest section start at or above it. */
export function sectionStart(lines: CreatorLine[], index: number) {
  for (let at = index; at >= 0; at--) if (lines[at]?.part) return at;
  return -1;
}

/** The boundary after a section starting at this line. */
export function sectionEnd(lines: CreatorLine[], index: number) {
  let end = index + 1;
  while (end < lines.length && !lines[end].part) end++;
  return end;
}
