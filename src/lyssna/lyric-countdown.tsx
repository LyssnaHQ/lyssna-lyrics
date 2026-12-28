import { forwardRef, memo, useLayoutEffect, useRef } from "react";
import { createCountdown } from "./countdown-motion";
import type { VocalGap } from "./lyric-motion";

export type CountdownClock = { current: ((time: number) => void) | undefined };

/** Shared waiting dots for the normal and floating lyrics views. */
export const LyricCountdown = memo(forwardRef(function LyricCountdown({
  gap,
  rightToLeft = false,
  clock,
  reduceMotion = false,
  visible = true,
  className = "",
}: {
  gap: VocalGap;
  rightToLeft?: boolean;
  clock: CountdownClock;
  reduceMotion?: boolean;
  visible?: boolean;
  className?: string;
}, ref: React.ForwardedRef<HTMLDivElement>) {
  const group = useRef<HTMLSpanElement>(null);
  const motion = useRef<ReturnType<typeof createCountdown> | null>(null);
  useLayoutEffect(() => {
    const span = group.current;
    const row = span?.parentElement;
    if (!span || !row || !visible) return;
    const draw = motion.current ??= createCountdown(span);
    let hidden = row.getAttribute("aria-hidden") === "true";
    const paint = (position: number) => {
      const outside = !(position >= gap.start && position < gap.end - 500);
      if (outside !== hidden) row.setAttribute("aria-hidden", String(hidden = outside));
      draw(gap, position, reduceMotion);
    };
    clock.current = paint;
    return () => { if (clock.current === paint) clock.current = undefined; };
  }, [clock, gap, reduceMotion, visible]);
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
