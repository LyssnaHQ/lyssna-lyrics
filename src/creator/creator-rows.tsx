import { creatorTimeline } from "./creator-timeline";
import { useMemo, type ReactNode } from "react";
import {
  lineDirection, lineSpan, romanParts, romanPieces, timed, wordBounds, wordDirection,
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
  return { span: lineSpan(line), readings, times, hasReadings, hasSplitReadings };
}

const timingByLine = new WeakMap<CreatorLine, ReturnType<typeof readRowTiming>>();

export function useRowTiming(lines: CreatorLine[]) {
  // Only timing boundaries change editor rows. The playhead, elapsed time,
  // and inline preview use the full clock.
  return useMemo(() => {
    const times = new Set<number>();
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
      for (const time of row.times) times.add(time);
    }
    return {
      spans, rows, hasReadings, hasLineTiming,
      timeline: creatorTimeline(lines, spans),
      boundaries: [...times].sort((left, right) => left - right),
    };
  }, [lines]);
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
