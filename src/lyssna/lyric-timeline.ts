import { preceding } from "../timeline";
import { engineLines, vocalEnd, vocalGaps, type VocalGap } from "./lyric-motion";
import type { Line } from "./types";

export function activeLines(lines: Line[], time: number): number[] {
  const engine = engineLines(lines);
  if (engine) return Array.from(engine.activeLines(time));
  const active: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.start_ms <= time && time < vocalEnd(line)) active.push(i);
  }
  return active;
}

export function lyricTimeline(lines: Line[]) {
  const ends: number[] = [];
  const boundaries = [0]; // Intro countdown starts before the first vocal.
  const leads: { start: number; index: number }[] = [];
  let lastEnd = -Infinity;
  let hasDuet = false;
  lines.forEach((line, index) => {
    const end = vocalEnd(line);
    ends.push(end);
    boundaries.push(line.start_ms, line.end_ms, end);
    lastEnd = Math.max(lastEnd, end);
    hasDuet ||= line.opposite;
    if (!line.background) leads.push({ start: line.start_ms, index });
  });
  // Credits and intro follow display order. During playback the last lead
  // at a shared timestamp wins, even when display order differs from time.
  const introLead = leads[0]?.index ?? 0;
  const lastLead = leads.at(-1);
  leads.sort((a, b) => a.start - b.start);
  boundaries.sort((a, b) => a - b);
  const leadAt = (time: number) => preceding(leads, time);
  return { ends, boundaries, lastEnd, hasDuet, introLead, lastLead, leadAt };
}

// Line classes and scroll targets only change at vocal boundaries. Keep
// the continuous clock for the animator, highlighter, dots and voice fades.
export function lineClock(boundaries: number[], time: number) {
  let low = 0, high = boundaries.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (boundaries[mid] <= time) low = mid + 1;
    else high = mid;
  }
  return boundaries[low - 1] ?? -Infinity;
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
