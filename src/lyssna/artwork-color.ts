import { ignoreFailure } from "../ignore-failure";
import { setBounded } from "../bounded-cache";
import { useEffect, useState } from "react";
import { drawLocalArtwork, isLocalArtwork } from "./local-artwork";

type Rgb = [number, number, number];

function toHsl([r, g, b]: Rgb): Rgb {
  const red = r / 255,
    green = g / 255,
    blue = b / 255;
  const max = Math.max(red, green, blue),
    min = Math.min(red, green, blue),
    lightness = (max + min) / 2;
  if (max === min) return [0, 0, lightness];
  const delta = max - min;
  const saturation =
    lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue =
    max === red
      ? (green - blue) / delta + (green < blue ? 6 : 0)
      : max === green
        ? (blue - red) / delta + 2
        : (red - green) / delta + 4;
  return [hue / 6, saturation, lightness];
}

function toRgb([h, s, l]: Rgb): Rgb {
  if (!s) return [l * 255, l * 255, l * 255].map(Math.round) as Rgb;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s,
    p = 2 * l - q;
  const channel = (t: number) => {
    const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)].map((value) =>
    Math.round(value * 255),
  ) as Rgb;
}

/**
 * Picks a header colour from RGBA pixels the way Spotify does: the most
 * common vivid hue, darkened enough for white text to stay readable.
 */
export function headerColor(pixels: Uint8ClampedArray): Rgb {
  const buckets = new Map<number, { weight: number; sum: Rgb }>();
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    if (pixels[index + 3] < 128) continue;
    const rgb: Rgb = [pixels[index], pixels[index + 1], pixels[index + 2]];
    const [hue, saturation, lightness] = toHsl(rgb);
    // Favour saturated mid-tones; near-white and near-black say little.
    const weight =
      0.05 + saturation * (1 - Math.abs(lightness - 0.5) * 1.6) ** 2;
    const key = saturation < 0.12 ? -1 : Math.round(hue * 12) % 12;
    const bucket = buckets.get(key) ?? { weight: 0, sum: [0, 0, 0] };
    bucket.weight += weight;
    bucket.sum = bucket.sum.map(
      (value, channel) => value + rgb[channel] * weight,
    ) as Rgb;
    buckets.set(key, bucket);
  }
  const best = [...buckets.values()].sort((a, b) => b.weight - a.weight)[0];
  if (!best) return [83, 83, 83];
  const average = best.sum.map((value) => value / best.weight) as Rgb;
  const [hue, saturation, lightness] = toHsl(average);
  return toRgb([
    hue,
    Math.min(saturation, 0.62),
    Math.min(Math.max(lightness, 0.22), 0.38),
  ]);
}

const cache = new Map<string, string | Promise<string | undefined>>();

async function sampleColor(url: string, preload: boolean) {
  const size = 24;
  let context: CanvasRenderingContext2D | undefined;
  if (isLocalArtwork(url)) {
    context = (await drawLocalArtwork(url, document, size, true))?.context;
  } else {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    if (preload) image.fetchPriority = "low";
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    context = canvas.getContext("2d", { willReadFrequently: true }) ?? undefined;
    context?.drawImage(image, 0, 0, size, size);
  }
  if (!context) return;
  const rgb = headerColor(context.getImageData(0, 0, size, size).data);
  return `rgb(${rgb.join(" ")})`;
}

// Share work across a queue handoff. Retain only the sampled colour, and
// keep generated artwork and large inline images out of the shared cache.
export function readArtworkColor(url: string, preload = false) {
  const cached = cache.get(url);
  if (cached) return cached;
  const pending = sampleColor(url, preload).catch(ignoreFailure).then(color => {
    if (cache.get(url) === pending) {
      if (color) cache.set(url, color);
      else cache.delete(url);
    }
    return color;
  });
  if (!url.startsWith("data:") && url.length <= 2048) setBounded(cache, url, pending, 64);
  return pending;
}

/** Header colour for an artwork URL, or undefined until it is known. */
export function useArtworkColor(url?: string) {
  const [sample, setSample] = useState<{ url: string; color: string }>();
  const cached = url ? cache.get(url) : undefined;
  const color = sample?.url === url ? sample?.color : typeof cached === "string" ? cached : undefined;
  useEffect(() => {
    if (!url || color) return;
    let live = true;
    void Promise.resolve(readArtworkColor(url)).then(value => {
      if (live && value) setSample({ url, color: value });
    });
    return () => { live = false; };
  }, [url, color]);
  return color;
}
