import { preceding, upperBound } from "../timeline";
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

function buildTimeline(lines: Line[]) {
  const ends: number[] = [];
  const boundaries = [0]; // Intro countdown starts before the first vocal.
  const leads: { start: number; index: number }[] = [];
  const order: number[] = [];
  let hasDuet = false;
  lines.forEach((line, index) => {
    const end = vocalEnd(line);
    ends.push(end);
    boundaries.push(line.start_ms, line.end_ms, end);
    order.push(index);
    hasDuet ||= line.opposite;
  });
  // Credits and intro follow display order. During playback the last lead
  // at a shared timestamp wins, even when display order differs from time.
  const introLead = Math.max(0, lines.findIndex(line => !line.background));
  const lastIndex = lines.findLastIndex(line => !line.background);
  const lastLead = lastIndex < 0 ? undefined : { start: lines[lastIndex].start_ms, index: lastIndex };
  order.sort((a, b) => lines[a].start_ms - lines[b].start_ms);
  const starts: number[] = [];
  const latestEnds: number[] = [];
  let lastEnd = -Infinity;
  // Prefix maxima let a seek skip completed rows without losing longer
  // vocals that overlap the rows that start after them.
  for (const index of order) {
    const line = lines[index];
    starts.push(line.start_ms);
    if (!line.background) leads.push({ start: line.start_ms, index });
    lastEnd = Math.max(lastEnd, ends[index]);
    latestEnds.push(lastEnd);
  }
  boundaries.sort((a, b) => a - b);
  const leadAt = (time: number) => preceding(leads, time);
  return { order, starts, latestEnds, ends, boundaries, lastEnd, hasDuet, introLead, lastLead, leadAt };
}

// Line classes and scroll targets only change at vocal boundaries. Keep
// the continuous clock for the animator, highlighter, dots and voice fades.
export function lineClock(boundaries: number[], time: number) {
  return boundaries[upperBound(boundaries, time) - 1] ?? -Infinity;
}

export function placeGaps(lines: Line[], showSections: boolean) {
  const sectionStarts = new Map<number, number>();
  if (showSections) lines.forEach((line, index) => {
    if (line.section && !sectionStarts.has(line.start_ms)) sectionStarts.set(line.start_ms, index);
  });
  const gapsAfterLine = new Map<number, VocalGap>();
  const gapsBeforeHeading = new Map<number, VocalGap>();
  for (const item of vocalGaps(lines)) {
    const heading = sectionStarts.get(item.end);
    // The opening countdown sits above the first section heading.
    if (item.after === -1 || heading === undefined) gapsAfterLine.set(item.after, item);
    else gapsBeforeHeading.set(heading, item);
  }
  return { gapsAfterLine, gapsBeforeHeading };
}
