import type { LanguageMode } from "../lyssna/language-mode";
import type { creatorTimeline } from "./creator-timeline";
import { textOf, type CreatorLine, type CreatorUnit, type Cursor } from "./ttml-creator-model";
import type { vocalLanes } from "./vocal-lanes";

export interface SpectrumSegment {
  source: CreatorLine | CreatorUnit;
  key: string;
  rgb?: string;
  kind: ReturnType<typeof vocalLanes>[number]["kind"];
  rows: number;
  lane: number;
  at: Cursor;
  text: string;
  start: number;
  end: number;
  roman?: string;
  chosen: boolean;
  current: boolean;
  whole: boolean;
}

interface LabelOptions {
  timeline: ReturnType<typeof creatorTimeline>;
  lanes: ReturnType<typeof vocalLanes>;
  cursorLine: number;
  cursorUnit: number;
  picked: ReadonlySet<number>;
  everyLine: boolean;
  wordRgb: (line: number, singer?: string) => string | undefined;
  romanizationMode: LanguageMode;
  displayedReadings?: string[][];
}

function lineReading(line: CreatorLine, readings?: string[]) {
  if (line.romanization) return line.romanization;
  if (!readings?.some(Boolean)) return;
  return line.units.map((unit, index) =>
    (index && !unit.joined ? " " : "") + (readings[index] || unit.text)).join("");
}

export interface SpectrumLine {
  line: CreatorLine;
  lineIndex: number;
  span: { start: number; end: number };
  chosen: boolean;
  rgb?: string;
  segments: SpectrumSegment[];
}

// Only the viewport moves while this layout is in use. Keep at most
// one window of labels, so long drafts don't retain offscreen words.
export function createSpectrumLabels(options: LabelOptions) {
  let previous: CachedLine[] = [];
  return (fromMs: number, toMs: number): SpectrumLine[] => {
    previous = spectrumLabels(options, fromMs, toMs, previous);
    return previous;
  };
}

// Each viewport edge can move freely between the closest excluded
// word and the closest included word. Words touching an edge are visible.
interface CachedLine extends SpectrumLine {
  previousEnd: number;
  firstEnd: number;
  lastStart: number;
  nextStart: number;
}

// Keep lane assignments for the entire song, but only make draggable
// labels for words and line ranges intersecting the visible time window.
function spectrumLabels({
  timeline, lanes, cursorLine, cursorUnit, picked, everyLine,
  wordRgb, romanizationMode, displayedReadings,
}: LabelOptions, fromMs: number, toMs: number, previous: CachedLine[]) {
  const visibleLines: CachedLine[] = [];
  let cursor = 0;
  let unchanged = true;
  const replace = romanizationMode === "replace";
  for (const lineIndex of timeline.inWindow(fromMs, toMs)) {
    const current = lineIndex === cursorLine;
    const chosen = current || picked.has(lineIndex);
    if (!everyLine && !chosen) continue;
    const line = timeline.lines[lineIndex];
    // Both windows are in document order. Even a partially visible
    // line can keep its labels until a word crosses the viewport edge.
    while (cursor < previous.length && previous[cursor].lineIndex < lineIndex) cursor++;
    const row = previous[cursor];
    if (row?.lineIndex === lineIndex &&
        row.previousEnd < fromMs && fromMs <= row.firstEnd &&
        row.lastStart <= toMs && toMs < row.nextStart) {
      if (cursor !== visibleLines.length) unchanged = false;
      visibleLines.push(row);
      continue;
    }
    unchanged = false;
    const span = timeline.spans[lineIndex]!;
    const rgb = line.background ? undefined : wordRgb(lineIndex);
    const segments: SpectrumSegment[] = [];
    const next = {
      line, lineIndex, span, chosen, rgb, segments,
      previousEnd: -Infinity, firstEnd: Infinity, lastStart: -Infinity, nextStart: Infinity,
    };
    visibleLines.push(next);
    const readings = displayedReadings?.[lineIndex];
    const { kind, rows, lane, unitLanes } = lanes[lineIndex];
    let hasTiming = false;
    for (let index = 0; index < line.units.length; index++) {
      const unit = line.units[index];
      const { start, end } = unit;
      if (start === undefined || end === undefined) continue;
      hasTiming = true;
      if (end < fromMs) {
        next.previousEnd = Math.max(next.previousEnd, end);
        continue;
      }
      if (start > toMs) {
        next.nextStart = Math.min(next.nextStart, start);
        continue;
      }
      next.firstEnd = Math.min(next.firstEnd, end);
      next.lastStart = Math.max(next.lastStart, start);
      segments.push({
        source: unit, key: lineIndex + ":" + index,
        rgb: !line.background && unit.sungBy ? wordRgb(lineIndex, unit.sungBy) : rgb,
        kind, rows, lane: unitLanes?.[index] ?? lane,
        at: { line: lineIndex, unit: index },
        text: replace ? readings?.[index] || unit.text : unit.text,
        start, end,
        roman: romanizationMode === "off" ? unit.roman : romanizationMode === "inline" ? readings?.[index] : undefined,
        chosen, current: current && index === cursorUnit, whole: false,
      });
    }
    if (hasTiming || span.end <= span.start) continue;
    const roman = lineReading(line, readings);
    segments.push({
      source: line, key: lineIndex + ":line", rgb, kind, rows, lane,
      at: { line: lineIndex, unit: 0 },
      text: replace && roman ? roman : textOf(line),
      start: span.start, end: span.end,
      roman: replace ? undefined : roman,
      chosen, current, whole: true,
    });
  }
  // Retain the annotation layer when no visible word or line changed.
  return unchanged && visibleLines.length === previous.length ? previous : visibleLines;
}
