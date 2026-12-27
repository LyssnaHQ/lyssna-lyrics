import { joinText } from "../lyssna/word-groups";
import { createRowClock, orderedTimes } from "./row-clock";
import { creatorTimeline } from "./creator-timeline";
import { useMemo, type ReactNode } from "react";
import {
  formatTime, hasKana, lineDirection, lineSpan, romanParts, romanPieces, timed, wordBounds, wordDirection,
  type CreatorLine, type CreatorUnit,
} from "./ttml-creator-model";

const noTimings: ReturnType<typeof romanPieces> = [];
const noReading = { parts: [] as string[], timings: noTimings };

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
  const ordered = orderedTimes(times);
  const aligned = span
    ? ordered[0] === span.start && ordered[ordered.length - 1] === span.end && !ordered.includes(NaN)
    : !ordered.length;
  // An open line uses its last start for layout. Only show authored ends.
  return { span, pillEnd: hasEnd ? span?.end : undefined, readings,
    times: ordered, aligned, hasReadings, hasSplitReadings, hasJapanese };
}

const timingByLine = new WeakMap<CreatorLine, ReturnType<typeof readRowTiming>>();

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
    let aligned = true;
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
      aligned &&= row.aligned;
      hasReadings ||= row.hasReadings;
      hasJapanese ||= row.hasJapanese;
      hasLineTiming ||= !!line.lineTiming;
    }
    const timeline = creatorTimeline(lines, spans);
    return {
      spans, rows, splitRows, hasReadings, hasLineTiming, hasJapanese,
      timeline, intervalAt: createRowClock(rows, timeline, aligned),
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
      const text = joinText(line.units, start, end);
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
