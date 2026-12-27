import { creatorTimeline } from "./creator-timeline";
import { useMemo, type ReactNode } from "react";
import {
  formatTime, hasKana, lineDirection, lineSpan, romanParts, romanPieces, timed, wordBounds, wordDirection,
  type CreatorLine, type CreatorUnit,
} from "./ttml-creator-model";

const noTimings: ReturnType<typeof romanPieces> = [];
const noReading = { parts: [] as string[], timings: noTimings };

function sortTimes(times: number[]) {
  return [...new Set(times)].sort((a, b) => a - b);
}

// Compact shared endpoints in place. Within a split word, each new tap
// moves just before its end. Use a full sort for larger overlaps.
function orderedTimes(times: number[]) {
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

function readRowTiming(line: CreatorLine) {
  const times: number[] = [];
  let hasEnd = false;
  if (line.lineTiming && !line.units.every(timed)) {
    times.push(line.lineTiming.start);
    if (line.lineTiming.end !== undefined) {
      times.push(line.lineTiming.end);
      hasEnd = true;
    }
  }
  let hasReadings = false;
  let hasSplitReadings = false;
  let hasJapanese = false;
  const readings = line.units.map(unit => {
    hasJapanese ||= hasKana(unit);
    if (unit.start !== undefined) times.push(unit.start);
    if (unit.end !== undefined) {
      times.push(unit.end);
      hasEnd = true;
    }
    if (!unit.roman) return noReading;
    hasReadings = true;
    const parts = romanParts(unit);
    if (parts.length < 2) return { parts, timings: noTimings };
    hasSplitReadings = true;
    const timings = romanPieces(unit, parts);
    // The word already supplied both endpoints. Adjacent pieces meet.
    for (let i = 1; i < timings.length; i++) times.push(timings[i].start);
    return { parts, timings };
  });
  const span = lineSpan(line);
  // An open line uses its last start for layout. Only show authored ends.
  return { span, pillEnd: hasEnd ? span?.end : undefined, readings,
    times: orderedTimes(times), hasReadings, hasSplitReadings, hasJapanese };
}

const timingByLine = new WeakMap<CreatorLine, ReturnType<typeof readRowTiming>>();

// The clock uses upperBound, so tied boundaries always advance together.
// Merge nearby backing vocals into the tail. For out-of-order edits that
// reach further back, fall back to one sort to bound the total work.
function clockBoundaries(rows: ReturnType<typeof readRowTiming>[], count: number) {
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

export function useRowTiming(lines: CreatorLine[]) {
  // Only timing boundaries change editor rows. The playhead, elapsed time,
  // and inline preview use the full clock.
  return useMemo(() => {
    const spans = new Array<ReturnType<typeof lineSpan>>(lines.length);
    const rows = new Array<ReturnType<typeof readRowTiming>>(lines.length);
    const splitRows: number[] = [];
    let hasReadings = false;
    let hasLineTiming = false;
    let hasJapanese = false;
    let count = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let row = timingByLine.get(line);
      if (!row) {
        row = readRowTiming(line);
        timingByLine.set(line, row);
      }
      spans[i] = row.span;
      if (row.hasSplitReadings) splitRows.push(i);
      rows[i] = row;
      count += row.times.length;
      hasReadings ||= row.hasReadings;
      hasJapanese ||= row.hasJapanese;
      hasLineTiming ||= !!line.lineTiming;
    }
    return {
      spans, rows, splitRows, hasReadings, hasLineTiming, hasJapanese,
      timeline: creatorTimeline(lines, spans),
      boundaries: clockBoundaries(rows, count),
    };
  }, [lines]);
}

// Reuse the element itself between clock updates. Bound each cache so old
// times from long drafts and repeated edits cannot accumulate indefinitely.
export function createTimePills() {
  const starts = new Map<number | undefined, ReactNode>();
  const ends = new Map<number | undefined, ReactNode>();
  return (ms?: number, end = false) => {
    const pills = end ? ends : starts;
    const cached = pills.get(ms);
    if (cached) return cached;
    const node = (
      <span className={`ttml-pill${end ? " end" : ""}${ms === undefined ? " empty" : ""}`}>
        {ms === undefined ? "--:--.---" : formatTime(ms)}
      </span>
    );
    if (pills.size >= 1024) pills.clear();
    pills.set(ms, node);
    return node;
  };
}

// Both the lyric and reading rows render these units. Only split words
// running against the line direction need a separate flex container.
function layoutLine(line: CreatorLine) {
  const direction = lineDirection(line);
  let runs: Map<number, number> | undefined;
  for (let start = 0; start < line.units.length;) {
    const { end } = wordBounds(line.units, start);
    if (end > start + 1) {
      const text = line.units.slice(start, end).map(unit => unit.text).join("");
      if (wordDirection(text) !== direction) (runs ??= new Map()).set(start, end);
    }
    start = end;
  }
  return { direction, runs };
}

const layouts = new WeakMap<CreatorLine, ReturnType<typeof layoutLine>>();

export function rowLayout(line: CreatorLine) {
  let layout = layouts.get(line);
  if (!layout) {
    layout = layoutLine(line);
    layouts.set(line, layout);
  }
  return layout;
}

export function renderUnits(line: CreatorLine, render: (unit: CreatorUnit, index: number) => ReactNode) {
  const { direction, runs } = rowLayout(line);
  if (!runs) return line.units.map(render);
  const nodes: ReactNode[] = [];
  for (let index = 0; index < line.units.length;) {
    const end = runs.get(index);
    if (end === undefined) {
      nodes.push(render(line.units[index], index));
      index++;
      continue;
    }
    const children: ReactNode[] = [];
    for (let i = index; i < end; i++) children.push(render(line.units[i], i));
    nodes.push(<span key={index} className="ttml-split-run" dir={direction === "rtl" ? "ltr" : "rtl"}>
      {children}
    </span>);
    index = end;
  }
  return nodes;
}
