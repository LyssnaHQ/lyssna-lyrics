import { indexVocals, upperBound } from "../timeline";
import { lineSpan } from "./line-timing";
import type { CreatorLine, CreatorUnit, Cursor } from "./ttml-creator-model";

/** Rows sharing a time range can all sing, including backing vocals. */
export function singingUnit(unit: CreatorUnit, position: number): unit is CreatorUnit & { start: number; end: number } {
  return unit.start !== undefined && unit.end !== undefined && !(position < unit.start || position >= unit.end);
}

export function creatorTimeline(lines: CreatorLine[], spans = lines.map(line => lineSpan(line))) {
  const order: number[] = [];
  for (let i = 0; i < spans.length; i++) if (spans[i]) order.push(i);
  const { starts, latestEnds, leads } = indexVocals(lines, order,
    index => spans[index]!.start, index => spans[index]!.end);

  function singingAt(position: number) {
    const singing = new Set<number>();
    let latest: (Cursor & { start: number }) | null = null;
    const last = upperBound(starts, position) - 1;
    const previous = order[last] ?? -1;
    let playingLine = previous;
    // Prefix maxima skip completed rows while retaining long overlapping vocals.
    for (let i = upperBound(latestEnds, position); i <= last; i++) {
      const line = order[i];
      if (position >= spans[line]!.end) continue;
      singing.add(line);
      playingLine = line;
      const units = lines[line].units;
      for (let unit = 0; unit < units.length; unit++) {
        const current = units[unit];
        if (!singingUnit(current, position)) continue;
        const { start } = current;
        // Equal word starts follow document order, independently of line start.
        if (!latest || start > latest.start || (start === latest.start && line >= latest.line)) {
          latest = { line, unit, start };
        }
      }
    }
    return {
      singing, latest,
      playingLine: latest?.line ?? playingLine,
      followLine: leads[last] ?? previous,
    };
  }
  // Include both viewport edges so words remain draggable at the boundary.
  // The spectrogram draws overlapping labels in document order.
  function inWindow(from: number, to: number) {
    const visible: number[] = [];
    const limit = upperBound(starts, to);
    let first = limit;
    while (first > 0 && latestEnds[first - 1] >= from) first--;
    let ordered = true;
    for (let i = first; i < limit; i++) {
      const index = order[i];
      if (spans[index]!.end >= from) {
        if (visible.length && index < visible[visible.length - 1]) ordered = false;
        visible.push(index);
      }
    }
    return ordered ? visible : visible.sort((a, b) => a - b);
  }
  return { singingAt, inWindow, spans, lines, order, starts, latestEnds };
}

// Dragging replaces only the edited rows. Check each identity in case a
// different draft arrived while a pointer was down.
export function previewTimeline(timeline: ReturnType<typeof creatorTimeline>, lines: CreatorLine[], preview: CreatorLine[]) {
  if (preview === lines) return timeline;
  return creatorTimeline(preview, preview.map((line, i) => line === lines[i] ? timeline.spans[i] : lineSpan(line)));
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
