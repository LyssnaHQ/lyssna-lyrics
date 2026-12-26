import { creatorTimeline } from "./creator-timeline";
import { useMemo, type ReactNode } from "react";
import {
  formatTime, lineDirection, lineSpan, romanParts, romanPieces, timed, wordBounds, wordDirection,
  type CreatorLine, type CreatorUnit,
} from "./ttml-creator-model";

const noTimings: ReturnType<typeof romanPieces> = [];
const noReading = { parts: [] as string[], timings: noTimings };

function readRowTiming(line: CreatorLine) {
  const times = new Set<number>();
  if (line.lineTiming && !line.units.every(timed)) {
    times.add(line.lineTiming.start);
    if (line.lineTiming.end !== undefined) times.add(line.lineTiming.end);
  }
  let hasReadings = false;
  let hasSplitReadings = false;
  const readings = line.units.map(unit => {
    if (unit.start !== undefined) times.add(unit.start);
    if (unit.end !== undefined) times.add(unit.end);
    if (!unit.roman) return noReading;
    hasReadings = true;
    const parts = romanParts(unit);
    if (parts.length < 2) return { parts, timings: noTimings };
    hasSplitReadings = true;
    const timings = romanPieces(unit, parts);
    for (const { start, end } of timings) {
      times.add(start);
      times.add(end);
    }
    return { parts, timings };
  });
  return { span: lineSpan(line), readings, times: [...times].sort((a, b) => a - b), hasReadings, hasSplitReadings };
}

const timingByLine = new WeakMap<CreatorLine, ReturnType<typeof readRowTiming>>();

function clockBoundaries(rows: ReturnType<typeof readRowTiming>[]) {
  const boundaries: number[] = [];
  let ordered = true;
  for (const { times } of rows) {
    if (!times.length) continue;
    const previous = boundaries.length ? boundaries[boundaries.length - 1] : undefined;
    if (previous !== undefined && times[0] < previous) ordered = false;
    for (let i = times[0] === previous ? 1 : 0; i < times.length; i++) boundaries.push(times[i]);
  }
  // Most drafts already run in time order. Overlapping vocals can also
  // contribute the same boundary from nonadjacent rows.
  if (!ordered) {
    boundaries.sort((a, b) => a - b);
    let write = 1;
    for (let i = 1; i < boundaries.length; i++) {
      if (boundaries[i] !== boundaries[write - 1]) boundaries[write++] = boundaries[i];
    }
    boundaries.length = write;
  }
  return boundaries;
}

export function useRowTiming(lines: CreatorLine[]) {
  // Only timing boundaries change editor rows. The playhead, elapsed time,
  // and inline preview use the full clock.
  return useMemo(() => {
    const spans: ReturnType<typeof lineSpan>[] = [];
    const rows: ReturnType<typeof readRowTiming>[] = [];
    let hasReadings = false;
    let hasLineTiming = false;
    for (const line of lines) {
      let row = timingByLine.get(line);
      if (!row) {
        row = readRowTiming(line);
        timingByLine.set(line, row);
      }
      spans.push(row.span);
      rows.push(row);
      hasReadings ||= row.hasReadings;
      hasLineTiming ||= !!line.lineTiming;
    }
    return {
      spans, rows, hasReadings, hasLineTiming,
      timeline: creatorTimeline(lines, spans),
      boundaries: clockBoundaries(rows),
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
