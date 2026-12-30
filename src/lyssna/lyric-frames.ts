import type { RefObject } from "react";
import type { PlaybackClock } from "../playback";
import type { LyricAnimator } from "./lyric-animator";

export const SEEK_JUMP_MS = 1_500;

/** Paint inside one interval. Crossing a line, voice or scroll boundary
 * asks React to commit the next set of rows before painting resumes. */
export function followLyricFrames(
  clock: PlaybackClock,
  animator: RefObject<LyricAnimator | undefined>,
  offset: number,
  start: number,
  end: number,
  paint: (time: number) => boolean,
) {
  // Commit before a replay of this exact position could count as a
  // seek. React would otherwise see unchanged time on the rewind.
  const limit = Math.min(start + SEEK_JUMP_MS, end);
  clock.afterStart = () => animator.current?.scheduleAfterScroll();
  clock.paint = position => {
    const time = position + offset;
    return time >= start && time < limit && paint(time);
  };
  return () => {
    clock.paint = undefined;
    clock.afterStart = undefined;
  };
}
