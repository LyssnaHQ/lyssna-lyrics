import { preceding } from "../timeline";
import type { Word, Line } from "./types";
import { lyricEngine } from "./lyric-engine";
import {
  animatorValues,
  idleScale,
  presetOf,
  type AnimatorSettings,
} from "./animator-tuning";

export interface AnimatedWord extends Word {
  /** A floating fragment keeps its place in the original held word. */
  letterOffset?: number;
  letterCount?: number;
}

type TimedLine = Pick<Line, "start_ms" | "end_ms"> & Partial<Pick<Line, "words" | "opposite" | "background">>;
const songs = new WeakMap<TimedLine[], NonNullable<ReturnType<typeof parseLines>>>();
function parseLines(lines: TimedLine[]) {
  if (!lyricEngine) return;
  // Each line has five header fields followed by one end time per word.
  let length = lines.length * 5;
  for (const line of lines) length += line.words?.length ?? 0;
  const packed = new Float64Array(length);
  let offset = 0;
  for (const line of lines) {
    packed[offset++] = line.start_ms;
    packed[offset++] = line.end_ms;
    packed[offset++] = line.opposite === undefined ? -1 : Number(line.opposite);
    packed[offset++] = Number(!!line.background);
    packed[offset++] = line.words?.length ?? 0;
    if (line.words) for (const word of line.words) packed[offset++] = word.end_ms;
  }
  return new lyricEngine.LyricLines(packed);
}

export function engineLines(lines: TimedLine[]) {
  if (!lyricEngine) return;
  let song = songs.get(lines);
  if (!song) {
    song = parseLines(lines);
    if (song) songs.set(lines, song);
  }
  return song;
}

export function vocalEnd(line: Pick<TimedLine, "end_ms" | "words">) {
  if (!line.words?.length) return line.end_ms;
  let end = line.words[0].end_ms;
  for (let i = 1; i < line.words.length; i++) end = Math.max(end, line.words[i].end_ms);
  return end;
}
export interface VocalGap {
  opposite?: boolean;
  start: number;
  end: number;
  after: number;
}

/** A dot waiting its turn, outside Simple lyrics mode. */
export const DORMANT_DOT_OPACITY = 0.35;
// Dot curves. Scale is normalized to a dormant dot (0.75 -> 1.05 -> 1), and
// lift is in lyric font sizes (a -0.12em offset). Its natural spline bows the lift to a peak near mid-turn.
const DOT_MOTION = {
  scale: naturalSpline([
    [0, 1],
    [0.7, 1.4],
    [1, 4 / 3],
  ]),
  lift: naturalSpline([
    [0, 0],
    [0.9, 0.12],
    [1, 0],
  ]),
  opacity: naturalSpline([
    [0, DORMANT_DOT_OPACITY],
    [0.6, 1],
    [1, 1],
  ]),
};
/** The fork finishes dots before the next vocal, leaving time to contract. */
export const COUNTDOWN_TAIL_MS = 550;
export const countdownVisible = (gap: VocalGap, time: number) =>
  time >= gap.start && time < gap.end - 500;

export interface CountdownDot {
  opacity: number;
  scale: number;
  glow: number;
  lift: number;
}

/** Where each dot is heading: it gradually swells, traces a smooth arc and
 * settles slightly smaller. All phases follow song time, including pauses and
 * seeks. CountdownSprings eases the dots toward these targets. */
export function countdownDots(
  gap: VocalGap,
  time: number,
  reduceMotion = false,
  dots: CountdownDot[] = [],
): CountdownDot[] {
  const progress =
    (time - gap.start) / Math.max(1, gap.end - gap.start - COUNTDOWN_TAIL_MS);
  for (let index = 0; index < 3; index++) {
    const phase = Math.max(0, Math.min(1, progress * 3 - index));
    const opacity = Math.min(1, DOT_MOTION.opacity(phase));
    const dot = dots[index] ??= {} as CountdownDot;
    dot.opacity = opacity;
    dot.scale = DOT_MOTION.scale(phase);
    dot.glow = (opacity - DORMANT_DOT_OPACITY) / (1 - DORMANT_DOT_OPACITY);
    dot.lift = reduceMotion ? 0 : DOT_MOTION.lift(phase);
  }
  return dots;
}

/** Dot springs (frequency, damping). The lift is underdamped,
 * so a finished dot lands with a slight bounce. */
const DOT_SPRINGS = {
  scale: [0.7, 0.6],
  lift: [1.25, 0.4],
  glow: [1, 0.5],
  opacity: [1, 0.5],
} as const;
type DotKey = keyof typeof DOT_SPRINGS;
const DOT_KEYS = Object.keys(DOT_SPRINGS) as DotKey[];

/** Eases countdown dots toward their targets like the fork. Jumps in song
 * time (a seek, a new gap) and reduced motion snap straight to the target. */
export class CountdownSprings {
  private dots?: Record<DotKey, Spring>[];
  private last?: { time: number; at: number };
  frame(
    targets: CountdownDot[],
    time: number,
    now: number,
    snap = false,
    result: CountdownDot[] = [],
  ): CountdownDot[] {
    const elapsed = this.last ? (now - this.last.at) / 1000 : 0;
    const jumped =
      !this.last ||
      Math.abs(time - this.last.time - elapsed * 1000) > 750 ||
      time < this.last.time - 50;
    this.last ??= { time, at: now };
    this.last.time = time;
    this.last.at = now;
    const settle = snap || jumped || !this.dots;
    this.dots ??= targets.map(
      (target) =>
        Object.fromEntries(
          DOT_KEYS.map((key) => [
            key,
            new Spring(target[key], DOT_SPRINGS[key][0], DOT_SPRINGS[key][1]),
          ]),
        ) as Record<DotKey, Spring>,
    );
    const seconds = Math.min(Math.max(elapsed, 0), 0.1);
    for (let index = 0; index < targets.length; index++) {
      const target = targets[index];
      const springs = this.dots![index];
      const dot = result[index] ??= {} as CountdownDot;
      for (const key of DOT_KEYS) {
        const spring = springs[key];
        spring.goal = target[key];
        if (settle) {
          spring.position = target[key];
          spring.velocity = 0;
        } else spring.step(seconds);
        dot[key] = spring.position;
      }
    }
    return result;
  }
}

const gapCache = new WeakMap<Line[], VocalGap[]>();

export function vocalGaps(lines: Line[]): VocalGap[] {
  const cached = gapCache.get(lines);
  if (cached) return cached;
  // Group in display order before sorting by time. An attached vocal can
  // start before its lead or answer it several seconds later.
  const intervals: { start: number; end: number; index: number; after: number }[] = [];
  lines.forEach((line, index) => {
    const phrase = intervals.at(-1);
    if (phrase && line.background && !line.standaloneBackground && !line.section) {
      phrase.start = Math.min(phrase.start, line.start_ms);
      phrase.end = Math.max(phrase.end, vocalEnd(line));
      phrase.after = index;
    } else {
      intervals.push({ start: line.start_ms, end: vocalEnd(line), index, after: index });
    }
  });
  intervals.sort((a, b) => a.start - b.start);
  const gaps: VocalGap[] = [];
  let end = 0,
    after = -1;
  for (const interval of intervals) {
    if (interval.start - end >= 2500)
      gaps.push({
        start: end,
        end: interval.start,
        after,
        opposite: lines[interval.index].opposite,
      });
    if (interval.start > end) {
      end = interval.end;
      after = interval.after;
    } else {
      end = Math.max(end, interval.end);
      after = Math.max(after, interval.after);
    }
  }
  gapCache.set(lines, gaps);
  return gaps;
}

export function vocalGap(lines: Line[], time: number) {
  const gap = preceding(vocalGaps(lines), time);
  return gap && time < gap.end ? gap : undefined;
}

/** After a restart or long seek, lyrics slide to the new line over this long
 * instead of springing through the whole song. */
export const GLIDE_MS = 700;
/** Scroll position `elapsed` ms into a glide, eased in and out. */
export function glideScroll(from: number, to: number, elapsed: number) {
  if (lyricEngine) return lyricEngine.glideScroll(from, to, elapsed);
  const t = Math.min(1, Math.max(0, elapsed / GLIDE_MS));
  const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
  return from + (to - from) * eased;
}
export interface ScrollSpring {
  position: number;
  velocity: number;
  target: number;
}
/** Analytic critical damping preserves velocity when the active line changes,
 * so scrolling glides between lines instead of snapping. */
export function stepScroll(spring: ScrollSpring, seconds: number): number {
  if (lyricEngine) {
    [spring.position, spring.velocity] = lyricEngine.stepScroll(spring.position, spring.velocity, spring.target, seconds);
    return spring.position;
  }
  const frequency = 7,
    offset = spring.position - spring.target;
  const combined = spring.velocity + frequency * offset;
  const decay = Math.exp(-frequency * seconds);
  spring.position = spring.target + (offset + combined * seconds) * decay;
  spring.velocity = (spring.velocity - frequency * combined * seconds) * decay;
  return spring.position;
}
/** Analytic damped spring ported from Fraktality/spr (MIT). Frequency is in
 * hertz. */
export class Spring {
  position: number;
  velocity = 0;
  goal: number;
  constructor(
    position: number,
    private frequency: number,
    public damping: number,
  ) {
    this.position = this.goal = position;
  }
  step(seconds: number, restTolerance = 0, settleRate = 0): number {
    const offset = this.position - this.goal;
    let v = this.velocity;
    if (!offset && !v) return this.position;
    // A critically damped return can still cross the goal if the incoming
    // velocity is too high. Bound it so offset + (v + f * offset) * t
    // keeps its sign even as the return speeds up.
    const d = settleRate ? 1 : this.damping;
    const f = this.frequency * 2 * Math.PI * (settleRate || 1);
    if (settleRate && offset * (v + f * offset) <= 0) v = -f * offset;
    // With a fixed goal, the undamped amplitude bounds the remaining travel.
    // Checking velocity too keeps a fast crossing from ending a bounce early.
    if (restTolerance && f > 0 && d >= 0 &&
        offset ** 2 + (v / f) ** 2 <= restTolerance ** 2) {
      this.velocity = 0;
      return this.position = this.goal;
    }
    if (d === 1) {
      const q = Math.exp(-f * seconds),
        w = seconds * q;
      this.position = offset * (q + w * f) + v * w + this.goal;
      this.velocity = v * (q - w * f) - offset * (w * f * f);
    } else if (d < 1) {
      const q = Math.exp(-d * f * seconds),
        c = Math.sqrt(1 - d * d),
        i = Math.cos(seconds * f * c),
        j = Math.sin(seconds * f * c),
        z = j / c,
        y = j / (f * c);
      this.position = (offset * (i + z * d) + v * y) * q + this.goal;
      this.velocity = (v * (i - z * d) - offset * (z * f)) * q;
    } else {
      const c = Math.sqrt(d * d - 1),
        r1 = -f * (d + c),
        r2 = -f * (d - c),
        co2 = (v - offset * r1) / (2 * f * c),
        co1 = Math.exp(r1 * seconds) * (offset - co2);
      this.position = co1 + co2 * Math.exp(r2 * seconds) + this.goal;
      this.velocity = co1 * r1 + co2 * Math.exp(r2 * seconds) * r2;
    }
    return this.position;
  }
  get asleep() {
    const offset = this.position - this.goal;
    return this.velocity ** 2 <= 1e-4 && offset ** 2 <= (1 / 3840) ** 2;
  }
}
/** Natural cubic spline through `points`. */
export function naturalSpline(points: readonly (readonly [number, number])[]) {
  const xs = points.map((point) => point[0]),
    ys = points.map((point) => point[1]),
    n = xs.length - 1;
  const below = new Array<number>(n + 1).fill(0),
    diagonal = [...below],
    above = [...below],
    right = [...below];
  for (let i = 1; i < n; i++) {
    const l = 1 / (xs[i] - xs[i - 1]),
      r = 1 / (xs[i + 1] - xs[i]);
    below[i] = l;
    diagonal[i] = 2 * (l + r);
    above[i] = r;
    right[i] = 3 * ((ys[i] - ys[i - 1]) * l * l + (ys[i + 1] - ys[i]) * r * r);
  }
  const first = 1 / (xs[1] - xs[0]),
    last = 1 / (xs[n] - xs[n - 1]);
  diagonal[0] = 2 * first;
  above[0] = first;
  right[0] = 3 * (ys[1] - ys[0]) * first * first;
  below[n] = last;
  diagonal[n] = 2 * last;
  right[n] = 3 * (ys[n] - ys[n - 1]) * last * last;
  for (let i = 1; i <= n; i++) {
    const m = below[i] / diagonal[i - 1];
    diagonal[i] -= m * above[i - 1];
    right[i] -= m * right[i - 1];
  }
  const slopes = [...right];
  slopes[n] = right[n] / diagonal[n];
  for (let i = n - 1; i >= 0; i--)
    slopes[i] = (right[i] - above[i] * slopes[i + 1]) / diagonal[i];
  return (x: number) => {
    let i = 1;
    while (i < n && xs[i] < x) i++;
    const width = xs[i] - xs[i - 1],
      t = (x - xs[i - 1]) / width,
      rise = ys[i] - ys[i - 1],
      a = slopes[i - 1] * width - rise,
      b = -slopes[i] * width + rise;
    return (
      (1 - t) * ys[i - 1] + t * ys[i] + t * (1 - t) * (a * (1 - t) + b * t)
    );
  };
}
/** Animation curves over a syllable's progress, and the springs that chase
 * them. Lift is a share of the font size. `tuneMotion` rebuilds them for the
 * chosen animator preset. */
export const MOTION = {
  settleWords: true,
  scale: naturalSpline([
    [0, 1],
    [0.7, 1.075],
    [1, 1],
  ]),
  letterScale: naturalSpline([
    [0, 1],
    [0.7, 1.175],
    [1, 1],
  ]),
  lift: naturalSpline([
    [0, 1 / 100],
    [0.9, -1 / 60],
    [1, 0],
  ]),
  // Letters rest level inside their held word, which carries the rest
  // height and idle scale for the whole word like any other.
  letterLift: naturalSpline([
    [0, 0],
    [0.9, -1 / 56],
    [1, 0],
  ]),
  glow: naturalSpline([
    [0, 0],
    [0.15, 1],
    [0.6, 1],
    [1, 0],
  ]),
  /** Frequency in hertz and damping ratio. */
  springs: {
    scale: [0.88, 0.64] as [number, number],
    lift: [1.45, 0.4] as [number, number],
    glow: [1.18, 0.56] as [number, number],
  },
  /** Scale unsung text rests at on the active line. */
  idleScale: 1,
  /** Glow left on sung letters while their held word waits between letters. */
  sungLetterGlow: 0.2,
  /** Held words finish their letters this much before the word ends. */
  emphasisTailMs: 250,
  /** Syllable goals lead song time by this much. The scale spring takes about
   * a quarter second to rise, and the fill shows nothing until its soft edge
   * enters the syllable, so goals sampled on time land behind the voice. */
  leadMs: 90,
  blurPerLine: 1.25,
  maxBlur: 1.25 * 5.465,
};
/** Applies an animator preset as the fork's rebuildAnimatorTuning: Legacy
 * keeps upstream's literal curves; other presets put their idle and peak
 * scales into the curves and multiply lift, glow and blur. */
export function tuneMotion(settings: AnimatorSettings = {}) {
  const preset = presetOf(settings),
    upstream = preset === "Legacy",
    tuning = animatorValues(settings),
    idle = idleScale(settings);
  lyricEngine?.tuneMotion(
    upstream, idle, tuning.wordPeakScale, tuning.letterPeakScale, tuning.verticalStrength,
    tuning.glowStrength, tuning.scaleFrequency, tuning.scaleDamping, tuning.verticalFrequency,
    tuning.verticalDamping, tuning.glowFrequency, tuning.glowDamping, tuning.blurStrength,
  );
  MOTION.settleWords = preset === "Lyssna";
  MOTION.idleScale = idle;
  MOTION.scale = naturalSpline([
    [0, idle],
    [0.7, tuning.wordPeakScale],
    [1, 1],
  ]);
  MOTION.letterScale = naturalSpline([
    [0, 1],
    [0.7, tuning.letterPeakScale],
    [1, 1],
  ]);
  const lift = upstream ? 1 : tuning.verticalStrength,
    glow = upstream ? 1 : tuning.glowStrength;
  // Strength scales the rise only. Unsung text keeps the 0.01em rest that
  // inactive lines share in CSS; scaling it too dropped a line's unsung
  // words below its sung ones (0.15em at strength 15).
  MOTION.lift = naturalSpline([
    [0, 1 / 100],
    [0.9, -lift / 60],
    [1, 0],
  ]);
  MOTION.glow = naturalSpline([
    [0, 0],
    [0.15, glow],
    [0.6, glow],
    [1, 0],
  ]);
  MOTION.springs = {
    scale: [tuning.scaleFrequency, tuning.scaleDamping],
    lift: [tuning.verticalFrequency, tuning.verticalDamping],
    glow: [tuning.glowFrequency, tuning.glowDamping],
  };
  MOTION.blurPerLine = 1.25 * tuning.blurStrength;
  MOTION.maxBlur = MOTION.blurPerLine * 5.465;
}
export type SungState = "unsung" | "active" | "sung";
export const sungState = (start: number, end: number, time: number) =>
  (time < start ? "unsung" : time >= end ? "sung" : "active") as SungState;
const progressOf = (start: number, end: number, time: number) =>
  time <= start ? 0 : time >= end ? 1 : (time - start) / (end - start);
export interface SyllableGoal {
  scale: number;
  /** Vertical offset in em; negative is up. */
  lift: number;
  /** Glow strength, 0 to 1. */
  glow: number;
  /** Leading edge of the sung gradient, in percent of the syllable width. */
  gradient: number;
}
// Sample the same tuned splines locally into animator-owned scratch space.
// Returning a WASM vector for every word or wave copies it into a new array.
export function wordGoal(
  start: number,
  end: number,
  time: number,
  goal: SyllableGoal = { scale: 1, lift: 0, glow: 0, gradient: 0 },
): SyllableGoal {
  const state = sungState(start, end, time),
    at =
      state === "unsung"
        ? 0
        : state === "sung"
          ? 1
          : progressOf(start, end, time);
  goal.scale = MOTION.scale(at);
  goal.lift = MOTION.lift(at);
  goal.glow = MOTION.glow(at);
  goal.gradient = state === "unsung" ? -20 : state === "sung" ? 100 : -20 + 120 * at;
  return goal;
}
/** Letters of a held word share its time evenly. The sung letter pops and its
 * neighbours follow with a steep falloff; letters lift twice as far. */
export function letterGoals(
  start: number,
  end: number,
  time: number,
  count: number,
  goals: SyllableGoal[] = [],
): SyllableGoal[] {
  const slot = (end - start) / Math.max(1, count),
    word = sungState(start, end, time);
  let active = -1,
    at = 0;
  for (let index = 0; word === "active" && index < count; index++) {
    const letterStart = start + index * slot;
    if (sungState(letterStart, letterStart + slot, time) === "active") {
      active = index;
      at = progressOf(letterStart, letterStart + slot, time);
      break;
    }
  }
  const rest = word === "sung" ? 1 : 0;
  const scale = MOTION.letterScale(rest), lift = MOTION.letterLift(rest) * 2, glow = MOTION.glow(rest);
  const peakScale = MOTION.letterScale(at), peakLift = MOTION.letterLift(at) * 2, peakGlow = MOTION.glow(at);
  for (let index = 0; index < count; index++) {
    const goal = goals[index] ??= { scale, lift, glow, gradient: 0 };
    goal.scale = scale;
    goal.lift = lift;
    goal.glow = glow;
    goal.gradient = word === "sung" ? 100 : -20;
    if (word !== "active") continue;
    const letterStart = start + index * slot;
    const state = sungState(letterStart, letterStart + slot, time);
    if (state === "unsung") continue;
    if (active >= 0) {
      const distance = Math.abs(index - active),
        falloff = 1 / (1 + distance ** 2.8),
        glowFalloff = 1 / (1 + distance * 0.9);
      goal.scale += (peakScale - scale) * falloff;
      goal.lift += (peakLift - lift) * falloff;
      goal.glow += (peakGlow - glow) * glowFalloff;
    } else if (state === "sung") goal.glow = MOTION.glow(MOTION.sungLetterGlow);
    goal.gradient =
      state === "sung"
        ? 100
        : index === active
          ? -20 + 120 * Math.sin((at * Math.PI) / 2)
          : -20;
  }
  return goals;
}
/** Springs for one syllable or letter. They start at full size and level,
 * where text outside the active line rests, and ease into the active line's
 * resting shape. */
export class SyllableSprings {
  private readonly settleWords = MOTION.settleWords;
  private returnSeconds = 0;
  scale: Spring;
  lift: Spring;
  glow: Spring;
  /** Springs start where unsung text rests, so a line becoming active does
   *  not visibly shrink from full size. */
  constructor(restScale = MOTION.scale(0), restLift = MOTION.lift(0)) {
    const { scale, lift, glow } = MOTION.springs;
    this.scale = new Spring(restScale, scale[0], scale[1]);
    this.lift = new Spring(restLift, lift[0], lift[1]);
    this.glow = new Spring(0, glow[0], glow[1]);
  }
  step(goal: SyllableGoal, seconds: number, finished = false, paintGlow = true) {
    this.scale.goal = goal.scale;
    this.lift.goal = goal.lift;
    // Keep full precision through the sung portion, including letter waves.
    // At rest allow 0.1% scale, 0.001em lift and under 0.6% glow opacity.
    // The fill finishes ahead of the voice. Ease from normal speed to the
    // fast tail over 120 ms, sampling mid-frame to handle low frame rates.
    let settleRate = 0;
    if (finished && this.settleWords) {
      const t = Math.min(1, (this.returnSeconds + seconds / 2) / 0.12);
      settleRate = 1 + t * t * (3 - 2 * t);
      this.returnSeconds += seconds;
    } else {
      this.returnSeconds = 0;
    }
    this.scale.step(seconds, finished ? 0.001 : 0, settleRate);
    this.lift.step(seconds, finished ? 0.001 : 0, settleRate);
    if (paintGlow) {
      this.glow.goal = goal.glow;
      this.glow.step(seconds, finished ? 0.003 : 0);
    }
  }
  /** Once a held word is sung its letters glide back to rest instead of
   *  dipping below it and bouncing as the line moves on. */
  settle() {
    this.scale.damping = Math.max(1, this.scale.damping);
    this.lift.damping = Math.max(1, this.lift.damping);
  }
  get transformAsleep() {
    return this.scale.asleep && this.lift.asleep;
  }
  get asleep() {
    return this.transformAsleep && this.glow.asleep;
  }
}
/** Text-shadow blur, in pixels, for a line `distance` lines from the active
 * one. */
export const lineBlur = (distance: number) =>
  lyricEngine?.lineBlur(distance) ?? Math.min(MOTION.blurPerLine * distance, MOTION.maxBlur);
/** Held syllables animate letter by letter. */
export function isEmphasis(word: Word, text: string) {
  return (
    // Estimated words have no real hold to animate letter by letter.
    !word.estimated &&
    word.end_ms - word.start_ms >= 1000 &&
    (text.length <= 32 || (text.length <= 64 && Array.from(text).length <= 32)) &&
    !/[\s֐-ࣿ]/u.test(text)
  );
}
/** Preserve per-syllable timing while keeping split words in one layout box. */
export function wordGroups(words: Word[]): Word[][] {
  const groups: Word[][] = [];
  for (const word of words) {
    const previous = groups.at(-1);
    if (
      previous &&
      !/^\s/u.test(word.text) &&
      !/\s$/u.test(previous.at(-1)!.text)
    )
      previous.push(word);
    else groups.push([word]);
  }
  return groups;
}
