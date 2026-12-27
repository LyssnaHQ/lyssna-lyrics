import { isHexColor, linearToSrgbByte, oklabToLinearRgb, rgbBytes, rgbHex, type Triple } from "../color";
import { isString } from "../value-types";
import { collapseWhitespace } from "../whitespace";
import { artistNames, voicesOf } from "./song-parts";

export const LYSSNA_NS = "https://lyssna.org/ns/ttml";
export { isHexColor as validVoiceColor };

export function voiceKey(voice: string): string {
  return groupKey(voice, artistNames(voice));
}

function groupKey(voice: string, names: string[]) {
  if (names.length < 2) return (names[0] ?? voice.trim()).toLowerCase();
  return names.map(name => name.toLowerCase()).sort().join(" & ");
}

export function hasMultipleVoices(voices: readonly string[]) {
  let first: string | undefined;
  for (const voice of voices) {
    const key = voiceKey(voice);
    if (!key) continue;
    first ??= key;
    if (key !== first) return true;
  }
  return false;
}

export type VoiceColors = Record<string, string>;
export function sameVoiceColors(a?: VoiceColors, b?: VoiceColors) {
  return a === b || !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
}

type ColoredSection = { singer?: string; voiceColors?: VoiceColors };

// Section headings travel with drafts and undo entries. Resolve by name so
// moving a voice to a different position never changes its color.
export function voicePalette(lines: readonly { voiceColors?: VoiceColors }[]) {
  const colors = new Map<string, string>();
  for (const line of lines) {
    if (!line.voiceColors) continue;
    for (const name of Object.keys(line.voiceColors)) {
      const color = line.voiceColors[name];
      if (isString(color) && isHexColor(color)) colors.set(voiceKey(name), color);
    }
  }
  return colors;
}

export function colorsForSection(names: readonly string[], palette: ReadonlyMap<string, string>) {
  if (!palette.size) return;
  const entries: [string, string][] = [];
  for (const name of names) {
    const color = palette.get(voiceKey(name));
    if (color) entries.push([name, color]);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function applyVoicePalette<T extends ColoredSection>(lines: T[], palette: ReadonlyMap<string, string>): T[] {
  let next = lines;
  // A repeated heading resolves to the same colors within this edit.
  const sections = palette.size && new Map<string, VoiceColors | undefined>();
  lines.forEach((line, index) => {
    const singer = line.singer;
    let voiceColors: VoiceColors | undefined;
    if (sections && singer) {
      if (!sections.has(singer)) sections.set(singer, colorsForSection(voicesOf(singer), palette));
      voiceColors = sections.get(singer);
    }
    if (sameVoiceColors(voiceColors, line.voiceColors)) return;
    if (next === lines) next = lines.slice();
    next[index] = { ...line, voiceColors: voiceColors && { ...voiceColors } };
  });
  return next;
}

/** How the API compares artists' names. */
export const artistKey = (name: string) =>
  collapseWhitespace(name.normalize("NFC")).toLowerCase();

export interface StoredVoiceColor {
  name: string;
  color: string;
  source: "upload" | "reviewer";
}

export interface VoiceSuggestion {
  color: string;
  /** The artists it comes from; more than one is a blend. */
  from: string[];
}

/** Colours to suggest for a song's voices from their artists' stored ones,
 *  picked or not. A group blends its members as this song shows them. */
export function suggestVoiceColors(
  voices: readonly string[],
  picked: ReadonlyMap<string, string>,
  stored: ReadonlyMap<string, StoredVoiceColor>,
  dismissed: ReadonlySet<string>,
) {
  const suggestions = new Map<string, VoiceSuggestion>();
  // A song with one voice shows it in white.
  if (voices.length < 2) return suggestions;
  const groups = new Map<string, string[]>();
  for (const voice of voices) {
    const names = artistNames(voice);
    const key = groupKey(voice, names);
    if (key) groups.set(key, names);
  }
  if (groups.size < 2) return suggestions;
  for (const [key, from] of groups) {
    if (!from.length) continue;
    const colors: string[] = [];
    for (const name of from) {
      const member = name.toLowerCase();
      const color = from.length === 1 ? stored.get(artistKey(name))?.color
        : picked.get(member) ?? (dismissed.has(member) ? undefined : stored.get(artistKey(name))?.color);
      if (!color) break;
      colors.push(color);
    }
    if (colors.length === from.length) suggestions.set(key, { color: averageVoiceColor(colors), from });
  }
  return suggestions;
}

function linearChannel(byte: number) {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function hexToOklab(hex: string): Triple {
  const bytes = rgbBytes(hex);
  const r = linearChannel(bytes[0]);
  const g = linearChannel(bytes[1]);
  const b = linearChannel(bytes[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function linearToHex([r, g, b]: Triple) {
  return rgbHex(linearToSrgbByte(r), linearToSrgbByte(g), linearToSrgbByte(b));
}

/** The OKLab midpoint, kept as saturated as the colours it blends. */
function averageVoiceColor(colors: readonly string[]): string {
  if (colors.every(color => color === colors[0])) return colors[0].toLowerCase();
  // Keep the summation order independent of how group members are listed.
  let L = 0, a = 0, b = 0, saturation = 0;
  for (const color of colors.map(color => color.toLowerCase()).sort()) {
    const [light, x, y] = hexToOklab(color);
    L += light;
    a += x;
    b += y;
    saturation += Math.hypot(x, y);
  }
  L /= colors.length;
  a /= colors.length;
  b /= colors.length;
  const chroma = Math.hypot(a, b);
  // Opposite hues meet at grey, where the midpoint has no hue to saturate.
  const scale = chroma < 0.02 ? 1 : saturation / colors.length / chroma;
  const at = (amount: number) => oklabToLinearRgb(L, a * amount, b * amount);
  const fits = (linear: Triple) =>
    linear.every((value) => value >= -0.0001 && value <= 1.0001);
  const saturated = at(scale);
  if (fits(saturated)) return linearToHex(saturated);
  let low = 0;
  let high = scale;
  for (let step = 0; step < 20; step++) {
    const middle = (low + high) / 2;
    if (fits(at(middle))) low = middle;
    else high = middle;
  }
  return linearToHex(at(low));
}
