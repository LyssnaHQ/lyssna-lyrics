import type { WrappedCard } from "./wrapped-layout";
import { wrappedImage } from "./wrapped-data";
import { within } from "./remote-lyrics";
// White lockup from Spotify's developer brand assets.
import spotifyLogo from "../assets/spotify-full-logo-white.svg?url&inline";

const WIDTH = 1080;
const HEIGHT = 1920;
const SIDE = 80;
const COLUMN = 485;
const ART_BOTTOM = 960;
const SWIRL_BLEED = 60;
const artworkWaitMs = 2000;
let exportLogo: Promise<HTMLImageElement | null> | undefined;
const loadedPictures = new Map<string, Promise<HTMLImageElement | null>>();

export type CardStyle = {
  background: string;
  accent: string;
  /** The year's colours, swirled behind the artwork. */
  palette: string[];
  /** Artwork for the card's names, such as its top song's cover. */
  art: string[];
  shape: "square" | "collage" | "circle";
};

function picture(source?: string) {
  if (!source) return Promise.resolve(null);
  const loaded = loadedPictures.get(source);
  if (loaded) return loaded;
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = source;
  const pending = image.decode().then(() => image, () => {
    if (loadedPictures.get(source) === pending) loadedPictures.delete(source);
    return null;
  });
  loadedPictures.set(source, pending);
  if (loadedPictures.size > 24) loadedPictures.delete(loadedPictures.keys().next().value!);
  return pending;
}

function fit(context: CanvasRenderingContext2D, text: string, width: number) {
  if (context.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && context.measureText(`${cut}…`).width > width)
    cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

function wrap(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  most: number,
) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > most) {
    const kept = lines.slice(0, most);
    kept[most - 1] = fit(context, lines.slice(most - 1).join(" "), width);
    return kept;
  }
  return lines;
}

function cover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  size: number,
  round: boolean,
) {
  const crop = Math.min(image.naturalWidth, image.naturalHeight);
  context.save();
  context.beginPath();
  if (round) context.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  else context.rect(x, y, size, size);
  context.clip();
  context.drawImage(
    image,
    (image.naturalWidth - crop) / 2,
    (image.naturalHeight - crop) / 2,
    crop,
    crop,
    x,
    y,
    size,
    size,
  );
  context.restore();
}

/** Blurred rings of the year's colours, a different swirl for each card. */
function swirl(palette: string[], seed: number) {
  const width = WIDTH + 2 * SWIRL_BLEED;
  const height = ART_BOTTOM + 2 * SWIRL_BLEED;
  const scale = 1 / 3;
  const layer = document.createElement("canvas");
  layer.width = width * scale;
  layer.height = height * scale;
  const paint = layer.getContext("2d");
  if (!paint) return layer;
  paint.scale(scale, scale);
  paint.translate(SWIRL_BLEED, SWIRL_BLEED);
  let state = seed * 9301 + 49297;
  const random = () => {
    state = (state * 9301 + 49297) % 233280;
    return state / 233280;
  };
  const colours = palette.length ? palette : ["#a1a2f7", "#cded74"];
  paint.fillStyle = colours[0];
  paint.fillRect(-SWIRL_BLEED, -SWIRL_BLEED, width, height);
  const centre = { x: WIDTH * (0.3 + random() * 0.4), y: 420 + random() * 160 };
  for (let ring = 16; ring > 0; ring--) {
    paint.strokeStyle = colours[ring % colours.length];
    paint.lineWidth = 46 + random() * 60;
    paint.beginPath();
    paint.ellipse(
      centre.x + (random() - 0.5) * 120,
      centre.y + (random() - 0.5) * 80,
      ring * 70,
      ring * 42,
      -0.3 + random() * 0.6,
      0,
      Math.PI * 2,
    );
    paint.stroke();
  }
  const blurred = document.createElement("canvas");
  blurred.width = layer.width;
  blurred.height = layer.height;
  const blur = blurred.getContext("2d");
  if (!blur) return layer;
  blur.filter = `blur(${34 * scale}px)`;
  blur.drawImage(layer, 0, 0);
  return blurred;
}

/** Plain words with their numbers set bold, as "Top 0.05% fan". */
function figures(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  font: string,
) {
  let at = x;
  for (const part of text.split(/(\s+)/)) {
    context.font = `${/\d/.test(part) ? 800 : 500} ${size}px ${font}`;
    context.fillText(part, at, y);
    at += context.measureText(part).width;
  }
}

function paintCard(canvas: HTMLCanvasElement, card: WrappedCard, style: CardStyle, backdrop: HTMLCanvasElement,
  art: (HTMLImageElement | null)[], logo: HTMLImageElement | null, storyTitle: boolean) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  const scale = canvas.width / WIDTH;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, WIDTH, HEIGHT);
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  const type = (size: number, weight = 800) =>
    (context.font = `${weight} ${size}px ${font}`);
  context.fillStyle = style.background;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.drawImage(backdrop, -SWIRL_BLEED, -SWIRL_BLEED, WIDTH + 2 * SWIRL_BLEED, ART_BOTTOM + 2 * SWIRL_BLEED);
  const fade = context.createLinearGradient(0, ART_BOTTOM - 220, 0, ART_BOTTOM);
  fade.addColorStop(0, `${style.background.slice(0, 7)}00`);
  fade.addColorStop(1, style.background);
  context.fillStyle = fade;
  context.fillRect(0, ART_BOTTOM - 220, WIDTH, 220);
  context.fillStyle = style.background;
  context.fillRect(0, ART_BOTTOM, WIDTH, HEIGHT - ART_BOTTOM);

  context.shadowColor = "#00000066";
  context.shadowBlur = 40 * scale;
  if (style.shape === "collage" && art.length >= 2) {
    const spots = [
      [40, 168],
      [656, 104],
      [388, 474],
    ];
    art.slice(0, 3).forEach((image, at) => {
      if (image) cover(context, image, spots[at][0], spots[at][1], 390, false);
    });
  } else if (art[0]) {
    const round = style.shape === "circle";
    const size = round ? 750 : 640;
    cover(
      context,
      art[0],
      (WIDTH - size) / 2,
      round ? 105 : 150,
      size,
      round,
    );
  }
  context.shadowColor = "transparent";

  context.textBaseline = "alphabetic";
  context.fillStyle = style.accent;

  if (storyTitle) {
    type(66, 850);
    context.fillText(fit(context, card.title, WIDTH - SIDE * 2), SIDE, 1005);
  }
  const sections = card.sections.filter((section) => section.values.length);
  const lists = sections.filter((section) => section.values.length > 2);
  const singles = sections.filter((section) => section.values.length <= 2);
  let y = storyTitle ? 1120 : lists.length ? 1030 : 1110;

  for (let at = 0; at < lists.length; at += 2) {
    let bottom = y;
    lists.slice(at, at + 2).forEach((section, side) => {
      const x = SIDE + side * COLUMN;
      let row = y;
      type(36, 500);
      context.fillText(fit(context, section.label, COLUMN - 40), x, row);
      row += 66;
      section.values.slice(0, 5).forEach((value, place) => {
        type(44, 800);
        context.fillText(`${place + 1}`, x, row);
        const width = COLUMN - 74;
        const measured = context.measureText(value.text).width;
        if (measured > width) type(Math.max(33, Math.floor(44 * width / measured)), 800);
        context.fillText(fit(context, value.text, width), x + 48, row);
        row += 62;
      });
      bottom = Math.max(bottom, row);
    });
    y = bottom + 50;
  }

  for (let at = 0; at < singles.length; at += 2) {
    let bottom = y;
    const row = singles.slice(at, at + 2);
    const wide = row.length === 1 && at + 1 >= singles.length;
    row.forEach((section, side) => {
      const x = SIDE + side * COLUMN;
      const width = wide ? WIDTH - SIDE * 2 : COLUMN - 40;
      let line = y;
      type(36, 500);
      context.fillText(fit(context, section.label, width), x, line);
      line += 14;
      const [main, ...rest] = section.values;
      const titleSize = 68;
      type(titleSize, 900);
      const widestWord = main.text.split(/\s+/).reduce(
        (widest, word) => Math.max(widest, context.measureText(word).width), 0,
      );
      if (widestWord > width) type(Math.max(36, Math.floor(titleSize * width / widestWord)), 900);
      for (const text of wrap(context, main.text, width, 2)) {
        line += 76;
        context.fillText(fit(context, text, width), x, line);
      }
      for (const value of rest) {
        line += 58;
        type(38, 600);
        figures(context, fit(context, value.text, width), x, line, 38, font);
      }
      bottom = Math.max(bottom, line);
    });
    y = bottom + 96;
  }

  if (card.caption && y < HEIGHT - 210) {
    context.fillStyle = "#ffffffd4";
    type(34, 500);
    wrap(context, card.caption, WIDTH - SIDE * 2, 2).forEach((line, at) =>
      context.fillText(line, SIDE, y + at * 44));
  }

  if (logo) context.drawImage(logo, SIDE, HEIGHT - 143, 220, 60);
  else {
    context.fillStyle = "#fff";
    type(47, 800);
    context.fillText("Spotify", SIDE, HEIGHT - 102);
  }
  context.fillStyle = style.accent;
  context.textAlign = "right";
  type(36, 800);
  context.fillText("SPOTIFY.COM/WRAPPED", WIDTH - SIDE, HEIGHT - 102);
  type(23, 500);
  context.fillText("Powered by lyssna.org", WIDTH - SIDE, HEIGHT - 66);
  context.textAlign = "start";
}

export function createCardRenderer(card: WrappedCard, style: CardStyle, seed = 0, storyTitle = false) {
  const art: (HTMLImageElement | null)[] = style.art.map(() => null);
  let logo: HTMLImageElement | null = null;
  let backdrop: HTMLCanvasElement | undefined;
  let assets: Promise<void>[] | undefined;
  let revision = 0;
  let encoded: { revision: number; png: Promise<Blob> } | undefined;

  function prepare() {
    return assets ??= [
      ...style.art.map((url, index) => picture(wrappedImage(url)).then(image => {
        art[index] = image;
        if (image) revision++;
      })),
      (exportLogo ??= picture(spotifyLogo)).then(image => {
        logo = image;
        if (image) revision++;
      }),
    ];
  }

  function paint(canvas: HTMLCanvasElement) {
    paintCard(canvas, card, style, backdrop ??= swirl(style.palette, seed + 1), art, logo, storyTitle);
  }

  function preview(canvas: HTMLCanvasElement) {
    canvas.width = WIDTH / 2;
    canvas.height = HEIGHT / 2;
    paint(canvas);
    let live = true;
    let frame = 0;
    for (const asset of prepare()) void asset.then(() => {
      if (live && !frame) frame = requestAnimationFrame(() => {
        frame = 0;
        paint(canvas);
      });
    });
    return () => { live = false; cancelAnimationFrame(frame); };
  }

  async function exportPng() {
    await within(Promise.all(prepare()), artworkWaitMs);
    if (encoded?.revision === revision) return encoded.png;
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    paint(canvas);
    const png = new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error("Couldn’t encode Wrapped card."));
      }, "image/png");
    }).catch(error => {
      if (encoded?.png === png) encoded = undefined;
      throw error;
    });
    encoded = { revision, png };
    return png;
  }

  return { preview, exportPng };
}
