import { upperBound } from "../timeline";
import { lineSpan, type CreatorLine, type Cursor } from "./ttml-creator-model";

export function creatorTimeline(lines: CreatorLine[], spans = lines.map(line => lineSpan(line))) {
  const order: number[] = [];
  spans.forEach((span, index) => { if (span) order.push(index); });
  // Stable sorting lets the last row win a tie, including on backward seeks.
  order.sort((a, b) => spans[a]!.start - spans[b]!.start);
  const starts: number[] = [];
  const ends: number[] = [];
  const leads: number[] = [];
  let lastEnd = -Infinity;
  let lead = -1;
  for (const index of order) {
    const span = spans[index]!;
    if (!lines[index].background) lead = index;
    lastEnd = Math.max(lastEnd, span.end);
    starts.push(span.start);
    ends.push(lastEnd);
    leads.push(lead);
  }

  function singingAt(position: number) {
    const live = new Set<string>();
    const singing = new Set<number>();
    let latest: (Cursor & { start: number }) | null = null;
    const last = upperBound(starts, position) - 1;
    const previous = order[last] ?? -1;
    let playingLine = previous;
    // Prefix maxima skip completed rows while retaining long overlapping vocals.
    for (let i = upperBound(ends, position); i <= last; i++) {
      const line = order[i];
      if (position >= spans[line]!.end) continue;
      singing.add(line);
      playingLine = line;
      const units = lines[line].units;
      for (let unit = 0; unit < units.length; unit++) {
        const { start, end } = units[unit];
        if (start === undefined || end === undefined || position < start || position >= end) continue;
        live.add(line + ":" + unit);
        // Equal word starts follow document order, independently of line start.
        if (!latest || start > latest.start || (start === latest.start && line >= latest.line)) {
          latest = { line, unit, start };
        }
      }
    }
    return {
      live, singing, latest,
      playingLine: latest?.line ?? playingLine,
      followLine: leads[last] >= 0 ? leads[last] : previous,
    };
  }
  // Include both viewport edges so words remain draggable at the boundary.
  // The spectrogram draws overlapping labels in document order.
  function inWindow(from: number, to: number) {
    const visible: { line: CreatorLine; lineIndex: number; span: NonNullable<typeof spans[number]> }[] = [];
    for (let i = upperBound(starts, to) - 1; i >= 0 && ends[i] >= from; i--) {
      const lineIndex = order[i];
      const span = spans[lineIndex]!;
      if (span.end >= from) visible.push({ line: lines[lineIndex], lineIndex, span });
    }
    return visible.sort((a, b) => a.lineIndex - b.lineIndex);
  }
  return { singingAt, inWindow };
}

export function cursorAt(lines: CreatorLine[], ms: number, timeline = creatorTimeline(lines)): Cursor {
  const { latest, playingLine: line } = timeline.singingAt(ms);
  if (latest) return { line: latest.line, unit: latest.unit };
  if (line < 0) return { line: 0, unit: 0 };
  let unit = 0;
  let latestStart = -Infinity;
  lines[line].units.forEach((each, index) => {
    if (each.start !== undefined && each.start <= ms && each.start >= latestStart) {
      latestStart = each.start;
      unit = index;
    }
  });
  return { line, unit };
}
