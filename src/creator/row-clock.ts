import { upperBound } from "../timeline";
import type { creatorTimeline } from "./creator-timeline";

export type RowClock = (time: number) => number | undefined;
type ClockRow = { times: number[] };

function sortTimes(times: number[]) {
  return [...new Set(times)].sort((a, b) => a - b);
}

// Compact shared endpoints in place. Within a split word, each new tap
// moves just before its end. Use a full sort for larger overlaps.
export function orderedTimes(times: number[]) {
  // Preserve the insertion order used by Array.sort on invalid times.
  if (times.includes(NaN)) return sortTimes(times);
  let count = 0;
  for (let i = 0; i < times.length; i++) {
    const time = times[i] || 0;
    if (!count || time > times[count - 1]) times[count++] = time;
    else if (time < times[count - 1]) {
      if (count < 2 || time <= times[count - 2]) return sortTimes(times);
      times[count] = times[count - 1];
      times[count - 1] = time;
      count++;
    }
  }
  times.length = count;
  return times;
}

// The clock uses upperBound, so tied boundaries always advance together.
// Merge nearby backing vocals into the tail. For out-of-order edits that
// reach further back, fall back to one sort to bound the total work.
function clockBoundaries(rows: ClockRow[]) {
  let count = 0;
  for (const row of rows) count += row.times.length;
  const boundaries = new Array<number>(count);
  let end = 0;
  let ordered = true;
  for (const { times } of rows) {
    if (!times.length) continue;
    const length = end;
    for (let i = 0; i < times.length; i++) boundaries[end++] = times[i];
    if (!ordered || !length || times[0] >= boundaries[length - 1]) continue;
    if (length > 64 && times[0] < boundaries[length - 64]) {
      ordered = false;
      continue;
    }
    let left = length - 1;
    let write = end;
    for (let right = times.length - 1; right >= 0; right--) {
      const time = times[right];
      while (left >= 0 && boundaries[left] > time) boundaries[--write] = boundaries[left--];
      boundaries[--write] = time;
    }
  }
  return ordered ? boundaries : new Float64Array(boundaries).sort();
}

// The caller compares interval IDs only within a single draft. Either
// a flat index or the last tap reached uniquely identifies the interval.
export function createRowClock(
  rows: ClockRow[],
  { order, starts, latestEnds }: ReturnType<typeof creatorTimeline>,
  aligned: boolean,
): RowClock {
  // Partial edits can put taps outside the line span. Use the flat index
  // for these and for long sustains that would require scanning many rows.
  for (let i = 64; aligned && i < starts.length; i++) {
    if (latestEnds[i - 64] > starts[i]) aligned = false;
  }
  if (!aligned) {
    // Paused edits never query the clock. Defer flattening until playback.
    let times: ReturnType<typeof clockBoundaries> | undefined;
    return (time: number) => upperBound(times ??= clockBoundaries(rows), time);
  }
  // Playback usually stays between the same two events for many ticks.
  let from: number | undefined;
  let to = -Infinity;
  return (time: number) => {
    if (time >= (from ?? -Infinity) && time < to) return from;
    const next = upperBound(starts, time);
    to = starts[next] ?? Infinity;
    from = undefined;
    // Only overlapping rows can have an earlier upcoming tap. The prefix
    // maximum accounts for every finished row before this group.
    for (let i = next - 1; i >= 0; i--) {
      const end = latestEnds[i];
      if (end <= time) {
        if (from === undefined || end > from) from = end;
        break;
      }
      const times = rows[order[i]].times;
      const index = upperBound(times, time);
      const previous = times[index - 1];
      if (from === undefined || previous > from) from = previous;
      if (index < times.length && times[index] < to) to = times[index];
    }
    return from;
  };
}
