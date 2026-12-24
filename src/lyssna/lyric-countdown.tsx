import { forwardRef, memo, useLayoutEffect, useRef } from "react";
import {
  CountdownSprings,
  countdownDots,
  countdownVisible,
  type CountdownDot,
  type VocalGap,
} from "./lyric-motion";

export type CountdownClock = { current: ((time: number) => void) | undefined };

/** Shared waiting dots for the normal and floating lyrics views. */
export const LyricCountdown = memo(forwardRef(function LyricCountdown({
  gap,
  rightToLeft = false,
  time = gap.start,
  clock,
  reduceMotion = false,
  visible = true,
  className = "",
}: {
  gap: VocalGap;
  rightToLeft?: boolean;
  time?: number;
  clock?: CountdownClock;
  reduceMotion?: boolean;
  visible?: boolean;
  className?: string;
}, ref: React.ForwardedRef<HTMLDivElement>) {
  const group = useRef<HTMLSpanElement>(null);
  const springs = useRef<CountdownSprings | null>(null);
  const targets = useRef<CountdownDot[]>([]);
  const dots = useRef<CountdownDot[]>([]);
  const styles = useRef<CSSStyleDeclaration[] | null>(null);
  useLayoutEffect(() => {
    const span = group.current;
    const row = span?.parentElement;
    if (!span || !row || !visible) return;
    const motion = springs.current ??= new CountdownSprings();
    const ink = styles.current ??= Array.from(span.children, dot => (dot as HTMLElement).style);
    const paint = (position: number) => {
      const hidden = String(!countdownVisible(gap, position));
      if (row.getAttribute("aria-hidden") !== hidden) row.setAttribute("aria-hidden", hidden);
      const values = motion.frame(countdownDots(gap, position, reduceMotion, targets.current),
        position, performance.now(), reduceMotion, dots.current);
      for (let i = 0; i < values.length; i++) {
        const dot = values[i];
        const style = ink[i];
        style.setProperty("--dot-opacity", dot.opacity.toFixed(4));
        style.setProperty("--dot-lift", dot.lift.toFixed(5));
        style.setProperty("--dot-scale", dot.scale.toFixed(4));
        style.setProperty("--dot-glow", dot.glow.toFixed(4));
      }
    };
    // Floating lyrics supply time directly. The scrolling view drives only
    // the current gap from its playback clock, including paused seeks.
    if (!clock) return paint(time);
    clock.current = paint;
    return () => { if (clock.current === paint) clock.current = undefined; };
  }, [clock, gap, reduceMotion, time, visible]);
  return (
    <div
      ref={ref}
      aria-hidden={!visible}
      className={`lyric-wait ${className} ${gap.opposite ? "opposite" : ""}`}
      role="status"
      aria-label="Instrumental break"
    >
      <span className="lyric-wait-dots" dir={rightToLeft ? "rtl" : "ltr"} ref={group}>
        <i /><i /><i />
      </span>
    </div>
  );
}));
