import { clamp01 } from "../unit-interval";
import { isString } from "../value-types";
import { collapseWhitespace } from "../whitespace";
import { artistNames, voicesOf } from "./song-parts";

export const LYSSNA_NS = "https://lyssna.org/ns/ttml";
export const validVoiceColor = (color: string) => /^#[0-9a-f]{6}$/i.test(color);

export function voiceKey(voice: string): string {
  const names = artistNames(voice);
  if (names.length < 2) return (names[0] ?? voice.trim()).toLowerCase();
  return names.map(name => name.toLowerCase()).sort().join(" & ");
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
      if (isString(color) && validVoiceColor(color)) colors.set(voiceKey(name), color);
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
  const named = new Map(voices.map((voice) => [voiceKey(voice), voice]));
  named.delete("");
  const suggestions = new Map<string, VoiceSuggestion>();
  // A song with one voice shows it in white.
  if (named.size < 2) return suggestions;
  for (const [key, voice] of named) {
    const from = artistNames(voice);
    const colors = from.flatMap((name) => {
      const member = voiceKey(name);
      const color =
        from.length > 1
          ? (picked.get(member) ??
            (dismissed.has(member)
              ? undefined
              : stored.get(artistKey(name))?.color))
          : stored.get(artistKey(name))?.color;
      return color ? [color] : [];
    });
    if (colors.length && colors.length === from.length)
      suggestions.set(key, { color: averageVoiceColor(colors), from });
  }
  return suggestions;
}

type Triple = [number, number, number];

function hexToOklab(hex: string): Triple {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)!
    .map((channel) => {
      const value = parseInt(channel, 16) / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinear([L, a, b]: Triple): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const linearToHex = (linear: Triple) =>
  "#" +
  linear
    .map((value) => {
      const channel =
        value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
      return Math.round(255 * clamp01(channel))
        .toString(16)
        .padStart(2, "0");
    })
    .join("");

/** The OKLab midpoint, kept as saturated as the colours it blends. */
function averageVoiceColor(colors: readonly string[]): string {
  if (new Set(colors).size === 1) return colors[0].toLowerCase();
  // Sorted so the order of a group's members can't change the rounding.
  const labs = colors
    .map((color) => color.toLowerCase())
    .sort()
    .map(hexToOklab);
  const mean = (pick: (lab: Triple) => number) =>
    labs.reduce((sum, lab) => sum + pick(lab), 0) / labs.length;
  const L = mean((lab) => lab[0]);
  const a = mean((lab) => lab[1]);
  const b = mean((lab) => lab[2]);
  const chroma = Math.hypot(a, b);
  // Opposite hues meet at grey, where the midpoint has no hue to saturate.
  const scale =
    chroma < 0.02 ? 1 : mean((lab) => Math.hypot(lab[1], lab[2])) / chroma;
  const at = (amount: number) => oklabToLinear([L, a * amount, b * amount]);
  const fits = (linear: Triple) =>
    linear.every((value) => value >= -0.0001 && value <= 1.0001);
  if (fits(at(scale))) return linearToHex(at(scale));
  let low = 0;
  let high = scale;
  for (let step = 0; step < 20; step++) {
    const middle = (low + high) / 2;
    if (fits(at(middle))) low = middle;
    else high = middle;
  }
  return linearToHex(at(low));
}
