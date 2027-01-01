import { ignoreFailure } from "../ignore-failure";
import { deleteIfCurrent, setBounded } from "../bounded-cache";
import { useEffect, useState } from "react";
import { drawLocalArtwork, isLocalArtwork } from "./local-artwork";

type Rgb = [number, number, number];
type Hsl = { hue: number; saturation: number; lightness: number };
type Bucket = { weight: number; red: number; green: number; blue: number };

function readHsl(r: number, g: number, b: number, out: Hsl) {
  const red = r / 255,
    green = g / 255,
    blue = b / 255;
  const max = Math.max(red, green, blue),
    min = Math.min(red, green, blue),
    lightness = (max + min) / 2;
  out.lightness = lightness;
  if (max === min) {
    out.hue = out.saturation = 0;
    return;
  }
  const delta = max - min;
  out.saturation =
    lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue =
    max === red
      ? (green - blue) / delta + (green < blue ? 6 : 0)
      : max === green
        ? (blue - red) / delta + 2
        : (red - green) / delta + 4;
  out.hue = hue / 6;
}

function toRgb(h: number, s: number, l: number): Rgb {
  if (!s) {
    const gray = Math.round(l * 255);
    return [gray, gray, gray];
  }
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
  const buckets = new Map<number, Bucket>();
  const color = { hue: 0, saturation: 0, lightness: 0 };
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    if (pixels[index + 3] < 128) continue;
    const r = pixels[index], g = pixels[index + 1], b = pixels[index + 2];
    readHsl(r, g, b, color);
    const { hue, saturation, lightness } = color;
    // Favour saturated mid-tones; near-white and near-black say little.
    const weight =
      0.05 + saturation * (1 - Math.abs(lightness - 0.5) * 1.6) ** 2;
    const key = saturation < 0.12 ? -1 : Math.round(hue * 12) % 12;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { weight: 0, red: 0, green: 0, blue: 0 };
      buckets.set(key, bucket);
    }
    bucket.weight += weight;
    bucket.red += r * weight;
    bucket.green += g * weight;
    bucket.blue += b * weight;
  }
  // Ties go to the first hue encountered, as with a stable descending sort.
  let best: Bucket | undefined;
  for (const bucket of buckets.values()) if (!best || bucket.weight > best.weight) best = bucket;
  if (!best) return [83, 83, 83];
  readHsl(best.red / best.weight, best.green / best.weight, best.blue / best.weight, color);
  return toRgb(color.hue, Math.min(color.saturation, 0.62), Math.min(Math.max(color.lightness, 0.22), 0.38));
}

type ColorRequest = {
  image?: HTMLImageElement;
  preload: boolean;
  result: Promise<string | undefined>;
  users: number;
};
const cache = new Map<string, string | ColorRequest>();
// Kawarp downsizes stills to a 128px square before blurring. Keep the
// last two queued samples separate from the larger colour cache.
const backgrounds = new Map<string, HTMLCanvasElement>();

export function preparedBackground(url: string) {
  const ready = backgrounds.get(url);
  if (ready) return ready;
  // The colour consumer owns cancellation. If it leaves before decoding
  // finishes, the background can still fall back to its own loader.
  const request = cache.get(url);
  if (request && typeof request !== "string" && request.preload && request.image) {
    request.image.fetchPriority = "auto";
    return request.result.then(() => backgrounds.get(url));
  }
}

function sampleImage(image: HTMLImageElement, size: number, willReadFrequently = false) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d", { willReadFrequently });
  if (!context) return;
  context.drawImage(image, 0, 0, size, size);
  return context;
}

function prepareBackground(url: string, image: HTMLImageElement) {
  try {
    const canvas = sampleImage(image, 128)?.canvas;
    if (!canvas) return;
    setBounded(backgrounds, url, canvas, 2);
    canvas.addEventListener("contextlost", () => deleteIfCurrent(backgrounds, url, canvas), { once: true });
  } catch { /* The normal background loader can still use the URL. */ }
}

async function sampleColor(url: string, image?: HTMLImageElement) {
  const size = 24;
  let context: CanvasRenderingContext2D | undefined;
  if (!image) {
    context = (await drawLocalArtwork(url, document, size, true))?.context;
  } else {
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.src = url;
    await image.decode();
    context = sampleImage(image, size, true);
  }
  if (!context) return;
  const rgb = headerColor(context.getImageData(0, 0, size, size).data);
  return `rgb(${rgb.join(" ")})`;
}

// Share work across a queue handoff. Keep generated artwork and large
// inline images out of the shared cache.
function readArtworkColor(url: string, preload: boolean) {
  const cached = cache.get(url);
  if (cached) return cached;
  const image = isLocalArtwork(url) ? undefined : new Image();
  if (image && preload) image.fetchPriority = "low";
  const result = sampleColor(url, image).catch(ignoreFailure).then(color => {
    const decoded = request.image;
    request.image = undefined;
    if (cache.get(url) === request) {
      if (!color) cache.delete(url);
      else {
        cache.set(url, color);
        if (preload && decoded && request.users) prepareBackground(url, decoded);
      }
    }
    return color;
  });
  const request: ColorRequest = { image, result, preload, users: 0 };
  if (!url.startsWith("data:") && url.length <= 2048) setBounded(cache, url, request, 64);
  return request;
}

export function watchArtworkColor(url: string, receive?: (color: string) => void) {
  const request = readArtworkColor(url, !receive);
  if (typeof request === "string") {
    receive?.(request);
    return;
  }
  request.users++;
  if (receive) {
    if (request.image) request.image.fetchPriority = "auto";
    void request.result.then(color => { if (color) receive?.(color); });
  }
  return () => {
    receive = undefined;
    if (--request.users || !request.image) return;
    // The foreground effect can claim this preload in the same React commit.
    queueMicrotask(() => {
      if (request.users || !request.image) return;
      deleteIfCurrent(cache, url, request);
      request.image.removeAttribute("src");
    });
  };
}

/** Header colour for an artwork URL, or undefined until it is known. */
export function useArtworkColor(url?: string) {
  const [sample, setSample] = useState<{ url: string; color: string }>();
  const cached = url ? cache.get(url) : undefined;
  const color = sample?.url === url ? sample?.color : typeof cached === "string" ? cached : undefined;
  useEffect(() => {
    if (!url || color) return;
    return watchArtworkColor(url, value => setSample({ url, color: value }));
  }, [url, color]);
  return color;
}
