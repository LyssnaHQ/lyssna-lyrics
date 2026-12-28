import { clamp01 } from "../unit-interval";
import type { VocalGap } from "./lyric-motion";
import { naturalSpline } from "./motion-curves";
import { fixed } from "./motion-format";
import { Spring } from "./motion-springs";

/** A dot waiting its turn, outside Simple lyrics mode. */
const DORMANT_DOT_OPACITY = 0.35;
// Scale is relative to a dormant dot. Lift is in lyric font sizes.
// The spline bows the lift to a peak near the middle of each turn.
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
// Leave enough time to contract before the next vocal.
const COUNTDOWN_TAIL_MS = 550;

// Spring positions stay at full precision. Only commit changes large
// enough to affect the formatted CSS property.
class DotSpring extends Spring {
  #written = "";

  draw(
    style: CSSStyleDeclaration, property: string, goal: number,
    seconds: number, snap: boolean, digits: 4 | 5 = 4,
  ) {
    const previous = this.position;
    this.goal = goal;
    if (snap) {
      this.position = goal;
      this.velocity = 0;
    } else this.step(seconds);
    if (this.#written && previous === this.position) return;
    const value = fixed(this.position, digits);
    if (value !== this.#written) style.setProperty(property, this.#written = value);
  }
}

function createDot(element: Element) {
  const style = (element as HTMLElement).style;
  const opacity = new DotSpring(0, 1, 0.5);
  const lift = new DotSpring(0, 1.25, 0.4);
  const scale = new DotSpring(0, 0.7, 0.6);
  const glow = new DotSpring(0, 1, 0.5);
  return (phase: number, seconds: number, snap: boolean, reduceMotion: boolean) => {
    const alpha = Math.min(1, DOT_MOTION.opacity(phase));
    opacity.draw(style, "--dot-opacity", alpha, seconds, snap);
    lift.draw(style, "--dot-lift", reduceMotion ? 0 : DOT_MOTION.lift(phase), seconds, snap, 5);
    scale.draw(style, "--dot-scale", DOT_MOTION.scale(phase), seconds, snap);
    glow.draw(style, "--dot-glow", (alpha - DORMANT_DOT_OPACITY) / (1 - DORMANT_DOT_OPACITY), seconds, snap);
  };
}

export function createCountdown(group: HTMLElement) {
  const dots = Array.from(group.children, createDot);
  let lastTime: number | undefined;
  let lastFrame = 0;
  return (gap: VocalGap, time: number, reduceMotion: boolean) => {
    const now = performance.now();
    const elapsed = (now - lastFrame) / 1000;
    // Seeks and long interruptions should land directly on the new phase.
    const snap = reduceMotion || lastTime === undefined ||
      Math.abs(time - lastTime - elapsed * 1000) > 750 || time < lastTime - 50;
    lastTime = time;
    lastFrame = now;
    const seconds = Math.min(Math.max(elapsed, 0), 0.1);
    const progress = (time - gap.start) / Math.max(1, gap.end - gap.start - COUNTDOWN_TAIL_MS);
    for (let i = 0; i < dots.length; i++)
      dots[i](clamp01(progress * 3 - i), seconds, snap, reduceMotion);
  };
}
