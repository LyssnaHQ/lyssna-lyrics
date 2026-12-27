import { indexVocals, upperBound } from "../timeline";
import { vocalEnd, vocalGaps, type VocalGap } from "./lyric-motion";
import type { Line } from "./types";

const timelines = new WeakMap<Line[], ReturnType<typeof buildTimeline>>();

export function lyricTimeline(lines: Line[]) {
  let timeline = timelines.get(lines);
  if (!timeline) {
    timeline = buildTimeline(lines);
    timelines.set(lines, timeline);
  }
  return timeline;
}

export function sameLineStarts(previous: Line[], next: Line[]) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  for (let i = 0; i < previous.length; i++) {
    const a = previous[i].start_ms, b = next[i].start_ms;
    if (a !== b && String(a ?? "") !== String(b ?? "")) return false;
  }
  return true;
}

export function activeLines(lines: Line[], time: number) {
  const { order, starts, latestEnds, ends } = lyricTimeline(lines);
  const active: number[] = [];
  const limit = upperBound(starts, time);
  for (let i = upperBound(latestEnds, time); i < limit; i++) {
    const index = order[i];
    if (time < ends[index]) active.push(index);
  }
  // A backing vocal can begin before its lead but still follows it on screen.
  if (active.length > 1) active.sort((a, b) => a - b);
  return active;
}

// Lead and backing starts can cross a few earlier ends. Insert nearby
// boundaries in order, leaving large inversions for a full sort.
function orderBoundaries(times: number[]) {
  for (let i = 1; i < times.length; i++) {
    const time = times[i];
    if (time >= times[i - 1]) continue;
    if (i >= 12 && time < times[i - 12]) return false;
    let at = i;
    while (at && time < times[at - 1]) {
      times[at] = times[at - 1];
      at--;
    }
    times[at] = time;
  }
  return true;
}

function buildTimeline(lines: Line[]) {
  const ends = new Array<number>(lines.length);
  let finite = true;
  const boundaries = [0]; // Intro countdown starts before the first vocal.
  let introLead: number | undefined;
  let lastLead: number | undefined;
  const order = new Array<number>(lines.length);
  let hasDuet = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const end = vocalEnd(line);
    ends[index] = end;
    finite &&= Number.isFinite(line.start_ms) && Number.isFinite(line.end_ms) && Number.isFinite(end);
    boundaries.push(line.start_ms, line.end_ms);
    // The clock crosses equal endpoints together.
    if (!Object.is(line.end_ms, end)) boundaries.push(end);
    order[index] = index;
    hasDuet ||= line.opposite;
    // The intro and credits follow display order.
    if (!line.background) {
      introLead ??= index;
      lastLead = index;
    }
  }
  const { starts, latestEnds, leads, lastEnd } = indexVocals(lines, order,
    index => lines[index].start_ms, index => ends[index]);
  if (!finite) {
    // Invalid times need the original insertion order for Array.sort.
    boundaries.length = 1;
    lines.forEach((line, index) => boundaries.push(line.start_ms, line.end_ms, ends[index]));
  }
  if (!finite || !orderBoundaries(boundaries)) boundaries.sort((a, b) => a - b);
  const leadAt = (time: number) => leads[upperBound(starts, time) - 1];
  return { order, starts, latestEnds, ends, boundaries, lastEnd, hasDuet, introLead: introLead ?? 0, lastLead, leadAt };
}

// Line classes and scroll targets only change at vocal boundaries. Keep
// the continuous clock for the animator, highlighter, dots and voice fades.
export function lineClock(boundaries: number[], time: number) {
  return boundaries[upperBound(boundaries, time) - 1] ?? -Infinity;
}

export function placeGaps(lines: Line[], showSections: boolean, ends: number[]) {
  const gaps = vocalGaps(lines, ends);
  if (!gaps.length) return;
  const sectionStarts = new Map<number, number>();
  if (showSections) lines.forEach((line, index) => {
    if (line.section && !sectionStarts.has(line.start_ms)) sectionStarts.set(line.start_ms, index);
  });
  let intro: VocalGap | undefined;
  const after: VocalGap[] = [];
  const before: VocalGap[] = [];
  for (const item of gaps) {
    const heading = sectionStarts.get(item.end);
    // The opening countdown sits above the first section heading.
    if (item.after === -1) intro = item;
    else if (heading === undefined) after[item.after] = item;
    else before[heading] = item;
  }
  return { intro, after, before };
}
