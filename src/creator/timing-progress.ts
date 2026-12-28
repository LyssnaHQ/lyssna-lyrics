import { useMemo } from "react";
import { createRowClock, orderedTimes } from "./row-clock";
import { creatorTimeline } from "./creator-timeline";
import { hasKana } from "./creator-text";
import { lineSpan, romanParts, romanPieces, timed } from "./line-timing";
import type { CreatorLine } from "./ttml-creator-model";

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
  let completed = 0;
  let backwards = 0;
  const readings = line.units.map(unit => {
    hasJapanese ||= hasKana(unit);
    if (unit.start !== undefined) times.push(unit.start);
    if (unit.end !== undefined) {
      if (unit.start !== undefined) {
        completed++;
        if (unit.end < unit.start) backwards++;
      }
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
  // The editor shows open words. TTML includes only complete ranges.
  const exportSpan = !line.units.length ? null
    : completed === line.units.length || line.lineTiming?.end !== undefined ? span
    : completed ? lineSpan(line, true) : null;
  const ordered = orderedTimes(times);
  const aligned = span
    ? ordered[0] === span.start && ordered[ordered.length - 1] === span.end && !ordered.includes(NaN)
    : !ordered.length;
  // An open line uses its last start for layout. Only show authored ends.
  return { span, exportSpan, completed, backwards, pillEnd: hasEnd ? span?.end : undefined, readings,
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
    let done = 0, total = 0, completeLines = 0, totalLines = 0, lineTimed = 0, backwards = 0;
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
      const length = line.units.length;
      if (length) {
        totalLines++;
        backwards += row.backwards;
        // A complete line range counts as one unless all units have timings.
        if (line.lineTiming?.end !== undefined && row.completed < length) lineTimed++;
        else {
          done += row.completed;
          total += length;
          if (row.completed === length) completeLines++;
        }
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
      progress: {
        done: done + lineTimed, total: total + lineTimed, lineTimed,
        completeLines: completeLines + lineTimed, totalLines, backwards, empty: !lines.length,
      },
      timeline, intervalAt: createRowClock(rows, timeline, aligned),
    };
  }, [lines]);
}

// Review only needs to know whether a saved draft has any finished timing.
export function hasCompletedTiming(lines: CreatorLine[]) {
  return lines.some(line => line.units.length && (line.lineTiming?.end !== undefined || line.units.some(timed)));
}

export function problems(summary: ReturnType<typeof useRowTiming>["progress"], byLine = false) {
  if (summary.empty) return ["Add some lyrics first."];
  const found: string[] = [];
  const { done, total, lineTimed, completeLines, totalLines, backwards } = summary;
  const words = total - lineTimed;
  if (byLine && completeLines < totalLines)
    found.push(`${totalLines - completeLines} of ${totalLines} ${totalLines === 1 ? "line needs" : "lines need"} timing.`);
  else if (done < total)
    found.push(
      `${total - done} of ${words} ${words === 1 ? "word has" : "words have"} no timing yet.`,
    );
  if (backwards)
    found.push(
      `${backwards} ${backwards === 1 ? "word ends" : "words end"} before ${backwards === 1 ? "it starts" : "they start"}.`,
    );
  return found;
}
