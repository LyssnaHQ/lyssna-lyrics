import { isHexColor, rgbBytes, rgbHex } from "../color";
import { clamp01 } from "../unit-interval";
import { isString } from "../value-types";
import { readLocalJson } from "../local-storage";
export const LEVEL_SPAN = 4;

export type ColorStop = { position: number; color: string };
export type Palette = "icy" | "green" | "gray" | "inferno" | "viridis" | "magma" | "heat" | "custom";
export const PALETTE_KEY = "lyssna.ttml-spectrum-palette";
export const COLOR_STOPS_KEY = "lyssna.ttml-spectrum-color-stops";
export const PALETTES: { id: Palette; name: string }[] = [
  { id: "icy", name: "Icy Blue" },
  { id: "green", name: "Green" },
  { id: "gray", name: "Grayscale" },
  { id: "inferno", name: "Inferno" },
  { id: "viridis", name: "Viridis" },
  { id: "magma", name: "Magma" },
  { id: "heat", name: "Heat" },
  { id: "custom", name: "Custom" },
];

function ramp(colors: string[]): ColorStop[] {
  return colors.map((color, index) => ({ color, position: index / (colors.length - 1) }));
}

export const DEFAULT_STOPS: ColorStop[] = [
  { position: 0, color: "#000000" },
  { position: 0.1, color: "#260066" },
  { position: 0.5, color: "#ff0000" },
  { position: 0.975, color: "#ffff00" },
  { position: 1, color: "#ffffff" },
];
export const MAX_STOPS = 24;
export function validPalette(value: unknown): value is Palette {
  return PALETTES.some(palette => palette.id === value);
}
export function validColorStops(value: unknown): value is ColorStop[] {
  return Array.isArray(value) && value.length >= 2 && value.length <= MAX_STOPS && value.every(stop =>
    stop && Number.isFinite(stop.position) && stop.position >= 0 && stop.position <= 1 &&
    isString(stop.color) && isHexColor(stop.color));
}

const styles = {
  inferno: ramp(["#000004", "#320a5e", "#781c6d", "#bb3654", "#ed6825", "#fbb41a", "#fcffa4"]),
  viridis: ramp(["#440154", "#443983", "#31688e", "#21918c", "#35b779", "#90d743", "#fde725"]),
  magma: ramp(["#000004", "#2d1161", "#721f81", "#b73779", "#f1605d", "#feb078", "#fcfdbf"]),
  heat: DEFAULT_STOPS,
};

// Aegisub's colour schemes, also available in AMLL's TTML tool.
function legacyColor(table: Uint8ClampedArray, at: number, palette: Palette, level: number) {
  if (palette === "gray") {
    table[at] = table[at + 1] = table[at + 2] = level * 255;
    return;
  }

  // HSL to RGB, with the hue measured in twelfths of a turn.
  const green = palette === "green";
  const hue = green ? 4 : (191 - 128 * level) * (12 / 255);
  const light = green ? (200 * level) / 255 : level;
  const saturation = green ? 1 : (128 * level + 127) / 255;
  const amplitude = saturation * Math.min(light, 1 - light);
  function channel(offset: number) {
    const k = (offset + hue) % 12;
    return Math.round(255 * (light - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  }
  table[at] = channel(0);
  table[at + 1] = channel(8);
  table[at + 2] = channel(4);
}

export function paletteTable(palette: Palette, custom = DEFAULT_STOPS) {
  const table = new Uint8ClampedArray(256 * 4);
  const stops = palette === "custom" ? custom : palette in styles ? styles[palette as keyof typeof styles] : undefined;
  const sorted = stops?.toSorted((left, right) => left.position - right.position).map(({ position, color }) =>
    ({ position, channels: rgbBytes(color) }));
  let right = 0;
  for (let index = 0; index < 256; index++) {
    const level = index / 255;
    const at = index * 4;
    table[at + 3] = 255;
    if (!sorted) {
      legacyColor(table, at, palette, level);
      continue;
    }
    while (right < sorted.length - 1 && sorted[right].position <= level) right++;
    const high = sorted[right];
    const low = sorted[Math.max(0, right - 1)];
    const spread = high.position - low.position;
    const mix = spread > 0 ? clamp01((level - low.position) / spread) : 1;
    for (let c = 0; c < 3; c++) {
      const start = low.channels[c];
      table[at + c] = start + mix * (high.channels[c] - start);
    }
  }
  return table;
}

export function paletteColor(table: Uint8ClampedArray, at: number) {
  return rgbHex(table[at], table[at + 1], table[at + 2]);
}

export function paletteStops(palette: Palette, custom: ColorStop[], table: Uint8ClampedArray): ColorStop[] {
  if (palette === "custom") return custom;
  if (palette in styles) return styles[palette as keyof typeof styles];
  return [0, 64, 128, 191, 255].map(index => ({
    position: index / 255,
    color: paletteColor(table, index * 4),
  }));
}

export function paletteGradient(stops: ColorStop[]) {
  const ordered = stops.toSorted((left, right) => left.position - right.position);
  return "linear-gradient(90deg in srgb, " + ordered.map(stop => stop.color + " " + stop.position * 100 + "%").join(", ") + ")";
}

export function storedPaletteTable() {
  try {
    const palette: unknown = readLocalJson(PALETTE_KEY);
    const stops: unknown = readLocalJson(COLOR_STOPS_KEY);
    return paletteTable(validPalette(palette) ? palette : "icy", validColorStops(stops) ? stops : DEFAULT_STOPS);
  } catch {
    return paletteTable("icy");
  }
}

export const colourIndex = (encoded: number, gain: number) =>
  Math.min(255, Math.floor((encoded / 65535) * LEVEL_SPAN * gain * 255 + 0.5));
