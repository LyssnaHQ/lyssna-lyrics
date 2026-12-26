import type { LanguageMode } from "../lyssna/language-mode";
import type { creatorTimeline } from "./creator-timeline";
import { textOf, timed, type CreatorLine, type CreatorUnit, type Cursor } from "./ttml-creator-model";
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
  fromMs: number;
  toMs: number;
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

// Keep lane assignments for the entire song, but only make draggable
// labels for words and line ranges intersecting the visible time window.
export function spectrumLabels({
  timeline, lanes, fromMs, toMs, cursorLine, cursorUnit, picked, everyLine,
  wordRgb, romanizationMode, displayedReadings,
}: LabelOptions) {
  const visibleLines = [];
  const replace = romanizationMode === "replace";
  for (const lineIndex of timeline.inWindow(fromMs, toMs)) {
    const current = lineIndex === cursorLine;
    const chosen = current || picked.has(lineIndex);
    if (!everyLine && !chosen) continue;
    const line = timeline.lines[lineIndex];
    const span = timeline.spans[lineIndex]!;
    const rgb = line.background ? undefined : wordRgb(lineIndex);
    const segments: SpectrumSegment[] = [];
    visibleLines.push({ line, lineIndex, span, chosen, rgb, segments });
    const readings = displayedReadings?.[lineIndex];
    const { kind, rows, lane, unitLanes } = lanes[lineIndex];
    if (!line.units.some(timed)) {
      if (span.end <= span.start) continue;
      const roman = lineReading(line, readings);
      segments.push({
        source: line, key: lineIndex + ":line", rgb, kind, rows, lane,
        at: { line: lineIndex, unit: 0 },
        text: replace && roman ? roman : textOf(line),
        start: span.start, end: span.end,
        roman: replace ? undefined : roman,
        chosen, current, whole: true,
      });
      continue;
    }
    for (let index = 0; index < line.units.length; index++) {
      const unit = line.units[index];
      const { start, end } = unit;
      if (start === undefined || end === undefined || end < fromMs || start > toMs) continue;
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
  }
  return visibleLines;
}
