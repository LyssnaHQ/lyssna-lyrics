import { clamp01 } from "../unit-interval";
import { codePointCount } from "../code-points";
import { naturalSpline, wordCurves } from "./motion-curves";
import { preceding } from "../timeline";
import type { Word, Line } from "./types";
import { Spring, SpringFactors } from "./motion-springs";
import {
  animatorValues,
  idleScale,
  presetOf,
  type AnimatorSettings,
} from "./animator-tuning";

export { naturalSpline } from "./motion-curves";
export { Spring, stepScroll, type ScrollSpring } from "./motion-springs";

export interface AnimatedWord extends Word {
  /** A floating fragment keeps its place in the original held word. */
  letterOffset?: number;
  letterCount?: number;
}

export function vocalEnd(line: Pick<Line, "end_ms"> & Partial<Pick<Line, "words">>) {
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
    const phase = clamp01(progress * 3 - index);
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
  #dots?: Record<DotKey, Spring>[];
  #last?: { time: number; at: number };
  frame(
    targets: CountdownDot[],
    time: number,
    now: number,
    snap = false,
    result: CountdownDot[] = [],
  ): CountdownDot[] {
    const elapsed = this.#last ? (now - this.#last.at) / 1000 : 0;
    const jumped =
      !this.#last ||
      Math.abs(time - this.#last.time - elapsed * 1000) > 750 ||
      time < this.#last.time - 50;
    this.#last ??= { time, at: now };
    this.#last.time = time;
    this.#last.at = now;
    const settle = snap || jumped || !this.#dots;
    this.#dots ??= targets.map(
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
      const springs = this.#dots![index];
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

export function vocalGaps(lines: Line[], ends?: number[]): VocalGap[] {
  const cached = gapCache.get(lines);
  if (cached) return cached;
  // Group in display order before sorting by time. An attached vocal can
  // start before its lead or answer it several seconds later.
  const intervals: { start: number; end: number; index: number; after: number }[] = [];
  let ordered = true;
  for (let index = 0; index < lines.length;) {
    let start = lines[index].start_ms;
    let end = ends ? ends[index] : vocalEnd(lines[index]);
    let after = index;
    while (after + 1 < lines.length) {
      const next = lines[after + 1];
      if (!next.background || next.standaloneBackground || next.section) break;
      after++;
      start = Math.min(start, next.start_ms);
      end = Math.max(end, ends ? ends[after] : vocalEnd(next));
    }
    if (index && !(start >= intervals[intervals.length - 1].start)) ordered = false;
    intervals.push({ start, end, index, after });
    index = after + 1;
  }
  if (!ordered) intervals.sort((a, b) => a.start - b.start);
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
  const t = clamp01(elapsed / GLIDE_MS);
  const x = t < 0.5 ? t : 2 - 2 * t;
  const cube = x * x * x;
  const eased = t < 0.5 ? 4 * cube : 1 - cube / 2;
  return from + (to - from) * eased;
}
/** Animation curves over a syllable's progress, and the springs that chase
 * them. Lift is a share of the font size. `tuneMotion` rebuilds them for the
 * chosen animator preset. */
export const MOTION = {
  settleWords: true,
  ...wordCurves(1, 1.075, 1.175, 1, 1),
  // Letters rest level inside their held word, which carries the rest
  // height and idle scale for the whole word like any other.
  letterLift: naturalSpline([
    [0, 0],
    [0.9, -1 / 56],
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
  MOTION.settleWords = preset === "Lyssna";
  MOTION.idleScale = idle;
  Object.assign(MOTION, wordCurves(
    idle,
    tuning.wordPeakScale,
    tuning.letterPeakScale,
    upstream ? 1 : tuning.verticalStrength,
    upstream ? 1 : tuning.glowStrength,
  ));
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
// The wave falloff depends only on the integer distance between letters.
const letterFalloff: number[] = [];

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
  const rest = word === "sung" ? 1 : 0;
  const scale = MOTION.letterScale(rest), lift = MOTION.letterLift(rest) * 2, glow = MOTION.glow(rest);
  // Compare the actual slot boundaries. Division and rounding can choose
  // a different letter at exactly the transition between two slots.
  let reached = 0, active = -1, at = 0;
  if (word === "active") {
    while (reached < count) {
      const letterStart = start + reached * slot;
      const letterEnd = letterStart + slot;
      const state = sungState(letterStart, letterEnd, time);
      if (state === "unsung") break;
      if (state === "active" && active < 0) {
        active = reached;
        at = progressOf(letterStart, letterEnd, time);
      }
      reached++;
    }
  }
  if (active >= 0) {
    const grow = MOTION.letterScale(at) - scale;
    const rise = MOTION.letterLift(at) * 2 - lift;
    const shine = MOTION.glow(at) - glow;
    for (let index = 0; index < reached; index++) {
      const goal = goals[index] ??= { scale, lift, glow, gradient: 0 };
      const distance = Math.abs(index - active);
      const falloff = letterFalloff[distance] ??= 1 / (1 + distance ** 2.8);
      goal.scale = scale + grow * falloff;
      goal.lift = lift + rise * falloff;
      goal.glow = glow + shine * (1 / (1 + distance * 0.9));
      goal.gradient = index < active ? 100 : -20;
    }
    goals[active].gradient = -20 + 120 * Math.sin((at * Math.PI) / 2);
  }
  const gradient = word === "sung" ? 100 : -20;
  for (let index = active < 0 ? 0 : reached; index < count; index++) {
    const goal = goals[index] ??= { scale, lift, glow, gradient };
    goal.scale = scale;
    goal.lift = lift;
    goal.glow = glow;
    goal.gradient = gradient;
  }
  // Adjacent slots can leave a tiny gap at a rounding boundary.
  if (active < 0 && reached) {
    const between = MOTION.glow(MOTION.sungLetterGlow);
    for (let index = 0; index < reached; index++) {
      goals[index].glow = between;
      goals[index].gradient = 100;
    }
  }
  return goals;
}

const scaleFactors = new SpringFactors();
const liftFactors = new SpringFactors();

/** Simple mode only moves vertically. Full motion uses the same return
 * speed for both lift and scale. */
export class SyllableLift extends Spring {
  readonly #settleWords = MOTION.settleWords;
  #returnSeconds = 0;

  constructor(restLift: number) {
    const { lift } = MOTION.springs;
    super(restLift, lift[0], lift[1]);
  }

  stepLift(goal: number, seconds: number, finished: boolean) {
    this.goal = goal;
    // Keep full precision through the sung portion, including letter waves.
    // At rest allow 0.1% scale, 0.001em lift and under 0.6% glow opacity.
    // The fill finishes ahead of the voice. Ease from normal speed to the
    // fast tail over 120 ms, sampling mid-frame to handle low frame rates.
    let settleRate = 0;
    if (finished && this.#settleWords) {
      const t = Math.min(1, (this.#returnSeconds + seconds / 2) / 0.12);
      settleRate = 1 + t * t * (3 - 2 * t);
      this.#returnSeconds += seconds;
    } else {
      this.#returnSeconds = 0;
    }
    this.step(seconds, finished ? 0.001 : 0, settleRate, liftFactors);
    return settleRate;
  }
}

/** Springs for one syllable or letter. They start at full size and level,
 * where text outside the active line rests, and ease into the active line's
 * resting shape. */
export class SyllableSprings {
  readonly lift: SyllableLift;
  readonly scale: Spring;
  readonly glow: Spring;

  constructor(restScale = MOTION.scale(0), restLift = MOTION.lift(0)) {
    this.lift = new SyllableLift(restLift);
    const { scale, glow } = MOTION.springs;
    this.scale = new Spring(restScale, scale[0], scale[1]);
    this.glow = new Spring(0, glow[0], glow[1]);
  }

  step(goal: SyllableGoal, seconds: number, finished = false, paintGlow = true) {
    const settleRate = this.lift.stepLift(goal.lift, seconds, finished);
    this.scale.goal = goal.scale;
    this.scale.step(seconds, finished ? 0.001 : 0, settleRate, scaleFactors);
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
  Math.min(MOTION.blurPerLine * distance, MOTION.maxBlur);
/** Held syllables animate letter by letter. */
export function isEmphasis(word: Word, text: string) {
  return (
    // Estimated words have no real hold to animate letter by letter.
    !word.estimated &&
    word.end_ms - word.start_ms >= 1000 &&
    (text.length <= 32 || (text.length <= 64 && codePointCount(text) <= 32)) &&
    !/[\s֐-ࣿ]/u.test(text)
  );
}
