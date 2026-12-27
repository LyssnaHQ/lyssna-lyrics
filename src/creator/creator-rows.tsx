import { joinText } from "../lyssna/word-groups";
import type { ReactNode } from "react";
import { formatTime, lineDirection, wordBounds, wordDirection, type CreatorLine, type CreatorUnit } from "./ttml-creator-model";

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
