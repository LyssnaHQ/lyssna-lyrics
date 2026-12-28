import { clamp01, smoothRamp } from "../unit-interval";
import { fixed, liftText, opacityText } from "./motion-format";
import { SyllableSprings, type SpringTuning, type SyllableLift } from "./lyric-motion";

// A shadow without glow only needs the current voice tint.
type Shadow = string | { radius: string; alpha: string; tint: string };
type WrittenStyles = {
  scale?: string;
  translate?: string;
  "--gradient-ratio"?: string;
  "--glow"?: Shadow;
  filter?: Shadow;
};

// Only pieces with springs need a record of the last painted transform.
export class PieceMotion extends SyllableSprings {
  finished = false;
  lastFill?: number;
  lastScale?: number;
  lastLift?: number;
  lastGlow?: number;
}

// Keep animation state in a consistent layout as letters enter the wave.
// Delay the springs and style values until their first use.
export class Piece {
  /** Paint the gradient on its glyph without passing it down through the word. */
  readonly paint?: HTMLElement;
  ratio?: number;
  /** Last values used to paint each style property. */
  written?: WrittenStyles;

  constructor(
    readonly element: HTMLElement,
    public springs?: PieceMotion,
    direct = false,
    readonly voice = false,
  ) {
    const child = direct ? element.firstElementChild : null;
    this.paint = child?.classList.contains("lyric-paint") ? child as HTMLElement : undefined;
  }
}

export class JoinedWord extends Piece {
  constructor(element: HTMLElement, public start: number, public end: number) {
    super(element, new PieceMotion());
  }
}

export const noLetters: readonly Piece[] = [];

export class Syllable extends Piece {
  simpleLift?: SyllableLift;
  wave?: boolean;
  rest?: "before" | "after";
  joinedWord?: JoinedWord;
  start = 0;
  end = 0;
  letters = noLetters;
  letterTuning?: SpringTuning;
  startedLetters?: number;
  letterOffset = 0;
  letterCount = 0;
  ripple?: { start: number; end: number };
}

export function letterPieces(node: HTMLElement, direct: boolean, voice: boolean) {
  const glyphs = node.getElementsByClassName("lyric-letter") as HTMLCollectionOf<HTMLElement>;
  const letters = new Array<Piece>(glyphs.length);
  for (let i = 0; i < letters.length; i++) {
    letters[i] = new Piece(glyphs[i], undefined, direct, voice);
  }
  return letters;
}

function lastStyles(target: Piece): WrittenStyles {
  return target.written ??= {};
}

export function scaleTo(target: Piece, value: string) {
  const written = lastStyles(target);
  if (written.scale === value) return;
  written.scale = value;
  target.element.style.setProperty("scale", value);
}

export function translateTo(target: Piece, value: string) {
  const written = lastStyles(target);
  if (written.translate === value) return;
  written.translate = value;
  target.element.style.setProperty("translate", value);
}

export function clear(target: Piece) {
  if (target.written) {
    for (const property of Object.keys(target.written)) target.element.style.removeProperty(property);
    target.written = undefined;
  }
  target.paint?.style.removeProperty("--sweep-start-stop");
}

export function sweep(target: Piece, ratio: number) {
  if (target.ratio === ratio) return;
  target.ratio = ratio;
  if (!target.paint) {
    const written = lastStyles(target);
    const value = fixed(ratio, 4);
    if (written["--gradient-ratio"] !== value) {
      written["--gradient-ratio"] = value;
      target.element.style.setProperty("--gradient-ratio", value);
    }
    return;
  }
  target.paint.style.setProperty("--sweep-start-stop", sweepStops.get(ratio) ?? sweepStop(ratio));
}

function sweepStop(ratio: number) {
  // Expand the horizontal sweep in lyrics.css once. The paint box includes
  // 0.35em of bleed per side, with extra travel at each end for italics.
  const overrun = (Math.max(0, ratio - 0.95) - Math.max(0, -0.15 - ratio)) * 20;
  const percent = 100 * ratio + 20 * overrun;
  const em = 0.35 * (1 - 2 * ratio + 0.6 * overrun);
  return `calc(${fixed(percent, 3)}% + ${fixed(em, 5)}em)`;
}

// The three motion modes use different starting positions and one shared end.
const sweepStops = new Map([1, -0.2, -0.5, -0.36].map(ratio => [ratio, sweepStop(ratio)]));

const voicePeak = 0.52;
const fullVoice = fixed(voicePeak, 4);

function rememberShadow(target: Piece, radius: string, alpha: string, tint: string) {
  // Compare the short fields before building a long CSS filter.
  const written = lastStyles(target);
  const previous = target.paint ? written.filter : written["--glow"];
  if (alpha && typeof previous === "object") {
    if (previous.alpha === alpha && previous.radius === radius && previous.tint === tint) return false;
    previous.alpha = alpha;
    previous.radius = radius;
    previous.tint = tint;
  } else {
    if (!alpha && previous === tint) return false;
    const updated = alpha ? { radius, alpha, tint } : tint;
    if (target.paint) written.filter = updated;
    else written["--glow"] = updated;
  }
  return true;
}

export function shadow(target: Piece, radius: string, opacity: number) {
  if (!target.paint) {
    const percent = opacity < 0.05 ? "" : opacityText(opacity);
    if (rememberShadow(target, radius, percent, "")) {
      const glow = percent ? `0 0 ${radius} color-mix(in srgb, var(--lyric-glow-color, white) ${percent}%, transparent)` : "";
      target.element.style.setProperty("--glow", glow);
    }
    return;
  }

  const alpha = opacity >= 0.05 ? opacityText(opacity) : "";
  let tint = "";
  if (target.voice) {
    // Match lyrics.css. Keep singer color and row fade live after the
    // glyph has stopped receiving frame updates.
    const strength = clamp01(((target.ratio ?? -0.2) + 0.15) / 0.55) * voicePeak;
    if (strength > 0) tint = strength === voicePeak ? fullVoice : fixed(strength, 4);
  }

  if (!rememberShadow(target, radius, alpha, tint)) return;
  let value = "";
  if (alpha) {
    const level = target.voice ? `calc(var(--lyssna-playback-glow, 1) * ${alpha}%)` : `${alpha}%`;
    value = `drop-shadow(0 0 ${radius} rgb(var(--lyric-glow-rgb, 255 255 255) / ${level}))`;
  }
  if (tint)
    value += ` drop-shadow(0 0 11px rgb(var(--voice-rgb) / calc(var(--voice-presence, 0) * var(--lyssna-playback-glow, 1) * ${tint})))`;
  else if (target.voice && !value) value = "none";
  target.element.style.setProperty("filter", value);
}

export function updateWave(syllable: Syllable, active: boolean) {
  if (syllable.wave === undefined || syllable.wave === active) return;
  syllable.wave = active;
  syllable.element.toggleAttribute("data-lyric-wave", active);
}

function paintAppleHighlight(target: Piece, progress: number, glow: number) {
  const ratio = progress <= 0 ? -0.36 : progress >= 1 ? 1 : 1.36 * progress - 0.36;
  const glowing = glow && progress > 0 && progress < 1;
  // A letter can still be lifting while its fill and halo stay at rest.
  if (!glowing && target.ratio === ratio) return;
  sweep(target, ratio);
  const halo = glowing ? glow * smoothRamp(progress * 3) * smoothRamp((1 - progress) * 3) : 0;
  shadow(target, ".14em", halo * 100);
}

export function animateAppleStyle(syllable: Syllable, time: number, reduceMotion: boolean) {
  const elapsed = time - syllable.start;
  const duration = Math.max(1, syllable.end - syllable.start);
  const { ripple, letters } = syllable;
  // Letter lift may begin before its fill and end after it. Only skip
  // a repeated endpoint when the whole word's envelope is also quiet.
  const rest = elapsed < 0 && (!ripple || time <= ripple.start) ? "before"
    : elapsed > duration + 1 && (!ripple || time >= ripple.end) ? "after" : undefined;
  if (rest && rest === syllable.rest) return;
  syllable.rest = rest;
  if (!ripple || !letters.length) {
    paintAppleHighlight(syllable, elapsed / duration, reduceMotion ? 0 : 0.18);
    return;
  }
  const letterMs = duration / letters.length;
  const wordEnvelope = smoothRamp((time - ripple.start) / 120) * smoothRamp((ripple.end - time) / 120);
  const width = Math.max(110, letterMs * 0.8);
  for (let index = 0; index < letters.length; index++) {
    const letter = letters[index];
    const progress = (elapsed - index * letterMs) / letterMs;
    paintAppleHighlight(letter, progress, reduceMotion ? 0 : 0.24);
    if (reduceMotion) continue;
    const distance = Math.abs(elapsed - (index + 0.5) * letterMs);
    const wave = 1 - smoothRamp(distance / width);
    const lift = wave * wordEnvelope * 0.016;
    translateTo(letter, lift > 0 ? liftText(-lift) : "");
  }
}
