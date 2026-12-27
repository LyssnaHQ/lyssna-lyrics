import { clamp01 } from "./unit-interval";

export type Triple = [number, number, number];

export const isHexColor = (color: string) => /^#[0-9a-f]{6}$/i.test(color);

/** Decode an already validated #rrggbb color. */
export function rgbBytes(hex: string): Triple {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

export function rgbHex(r: number, g: number, b: number) {
  return "#" + ((r << 16) | (g << 8) | b).toString(16).padStart(6, "0");
}

export function oklabToLinearRgb(l: number, a: number, b: number): Triple {
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;
  return [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ];
}

export function linearToSrgbByte(value: number): number {
  const clamped = clamp01(value);
  const encoded =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}
