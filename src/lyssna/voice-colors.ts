import { artistNames, singerSeparator, voicesOf, voiceStyleIndex } from "../creator/song-parts";
import { voiceKey, voicePalette } from "../creator/voice-palette";
import type { Line, Word } from "./types";

const SOLO_SEEDS = [
  "106 184 255",
  "255 138 92",
  "110 231 183",
  "255 138 196",
  "253 211 94",
  "165 180 252",
] as const;

const GROUP_SEEDS = ["199 155 255"] as const;

const GOLDEN_ANGLE = 137.50776405003785;

const SOLO_TIERS: readonly [number, number][] = [
  [0.78, 0.16],
  [0.84, 0.125],
  [0.72, 0.19],
  [0.81, 0.15],
  [0.75, 0.14],
];

const GROUP_TIERS: readonly [number, number][] = [
  [0.8, 0.145],
  [0.74, 0.175],
  [0.85, 0.115],
  [0.77, 0.16],
];

function oklchToLinearRgb(l: number, c: number, hueDeg: number): [number, number, number] {
  const rad = (hueDeg * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;
  return [
    +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ];
}

function inGamut([r, g, b]: [number, number, number]): boolean {
  return r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1;
}

function linearToSrgbByte(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  const encoded =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

/** Converts OKLCH to an sRGB triplet, reducing chroma to stay in gamut without shifting hue. */
function oklchToRgbString(l: number, targetC: number, hueDeg: number): string {
  let rgb = oklchToLinearRgb(l, targetC, hueDeg);
  if (!inGamut(rgb)) {
    let low = 0;
    let high = targetC;
    for (let step = 0; step < 10; step++) {
      const mid = (low + high) / 2;
      const candidate = oklchToLinearRgb(l, mid, hueDeg);
      if (inGamut(candidate)) {
        low = mid;
        rgb = candidate;
      } else {
        high = mid;
      }
    }
  }
  return `${linearToSrgbByte(rgb[0])} ${linearToSrgbByte(rgb[1])} ${linearToSrgbByte(rgb[2])}`;
}

function soloColorAt(index: number): string {
  if (index < SOLO_SEEDS.length) return SOLO_SEEDS[index];
  const n = index - SOLO_SEEDS.length;
  const [l, c] = SOLO_TIERS[n % SOLO_TIERS.length];
  const hue = (195 + n * GOLDEN_ANGLE) % 360;
  return oklchToRgbString(l, c, hue);
}

function groupColorAt(index: number): string {
  if (index < GROUP_SEEDS.length) return GROUP_SEEDS[index];
  const n = index - GROUP_SEEDS.length;
  const [l, c] = GROUP_TIERS[n % GROUP_TIERS.length];
  const hue = (295 + (n + 1) * GOLDEN_ANGLE) % 360;
  return oklchToRgbString(l, c, hue);
}

export interface HeadingVoice {
  name: string;
  rgb: string;
  /** Separator immediately before this voice in the section heading. */
  before: string;
}

// Shared voices keep one color and timing identity. Only the displayed
// heading counts their individual members when placing the final "&".
export function headingArtists(voices: readonly HeadingVoice[]): HeadingVoice[] {
  const artists = voices.flatMap(voice =>
    artistNames(voice.name).map(name => ({ name, rgb: voice.rgb })),
  );
  return artists.map((artist, index) => ({ ...artist, before: singerSeparator(index, artists.length) }));
}

export interface LineVoice {
  /** RGB triplet (e.g. "199 155 255") for the voice singing this line. */
  lineRgb?: string;
  /** Ordered RGBs for the section's voices, for per-word voice overrides. */
  voiceRgbs?: readonly string[];
  /** Voices to render in the section heading when this line starts one. */
  headingVoices?: readonly HeadingVoice[];
}

function headingParts(singer: string): { name: string; before: string }[] {
  const voices = voicesOf(singer);
  return voices.map((name, index) => ({
    name,
    before: singerSeparator(index, voices.length),
  }));
}

export function wordVoiceRgb(
  word: Pick<Word, "sung_by">,
  voiceRgbs?: readonly string[],
): string | undefined {
  const index = voiceStyleIndex(word.sung_by);
  if (index === undefined || !voiceRgbs?.length) return undefined;
  return voiceRgbs[index];
}

const inkWeights = new Map<string, string>();

/** Keep pale singer colors distinct from white without amplifying the glow.
 * Measure the channel differences in the same sRGB space as the text mix.
 * Limit the boost for near-neutral colors so gray lyrics stay bright. */
export function singerInkWeight(rgb: string): string {
  const cached = inkWeights.get(rgb);
  if (cached) return cached;
  const [r, g, b] = rgb.split(" ").map(Number);
  const distance = Math.sqrt(
    0.2126 * (255 - r) ** 2 + 0.7152 * (255 - g) ** 2 + 0.0722 * (255 - b) ** 2,
  );
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  const limit = 25 + 30 * Math.min(1, spread / 64);
  // Aim for a weighted difference of 34 levels after mixing with white.
  const weight = `${Math.round(Math.max(25, Math.min(limit, 3400 / Math.max(1, distance))))}%`;
  if (inkWeights.size >= 128) inkWeights.clear();
  inkWeights.set(rgb, weight);
  return weight;
}

/** Assigns a consistent RGB colour per distinct singer/group across the song. */
export function resolveSongVoices(lines: readonly (Pick<Line, "section" | "section_singer" | "voiceColors"> & { sung_by?: string })[]): LineVoice[] {
  const overrides = voicePalette(lines);
  const palette = new Map<string, string>();
  let soloIndex = 0;
  let groupIndex = 0;

  const colorOf = (voice: string): string => {
    const key = voiceKey(voice);
    let rgb = palette.get(key);
    if (!rgb) {
      const isGroup = artistNames(voice).length > 1;
      rgb = isGroup ? groupColorAt(groupIndex++) : soloColorAt(soloIndex++);
      const custom = overrides.get(key);
      if (custom) rgb = custom.slice(1).match(/../g)!.map(channel => parseInt(channel, 16)).join(" ");
      palette.set(key, rgb);
    }
    return rgb;
  };

  for (const line of lines) {
    if (!line.section || !line.section_singer?.trim()) continue;
    for (const voice of voicesOf(line.section_singer)) colorOf(voice);
  }

  // A single named singer needs no automatic tint. Keep the heading and
  // explicit TTML colors, but skip line color fades for ordinary solo songs.
  const solo = soloIndex === 1 && groupIndex === 0 && !overrides.has(palette.keys().next().value!);
  let currentRgbs: readonly string[] | undefined;

  return lines.map((line) => {
    let headingVoices: HeadingVoice[] | undefined;
    if (line.section) {
      const singer = line.section_singer?.trim() ?? "";
      const parts = headingParts(singer);
      if (parts.length) {
        headingVoices = parts.map((part) => ({
          name: part.name,
          rgb: solo ? "255 255 255" : colorOf(part.name),
          before: part.before,
        }));
        currentRgbs = solo ? undefined : headingVoices.map((voice) => voice.rgb);
      } else {
        currentRgbs = undefined;
      }
    }
    const voiceIndex = voiceStyleIndex(line.sung_by) ?? 0;
    const lineRgb = currentRgbs
      ? (currentRgbs[voiceIndex] ?? currentRgbs[0])
      : undefined;
    return {
      ...(lineRgb && { lineRgb }),
      ...(currentRgbs && currentRgbs.length > 1 && { voiceRgbs: currentRgbs }),
      ...(headingVoices && { headingVoices }),
    };
  });
}
