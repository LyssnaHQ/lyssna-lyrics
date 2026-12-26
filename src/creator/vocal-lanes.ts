import { upperBound } from "../timeline";
import { lineSpan, type CreatorLine } from "./ttml-creator-model";

type VocalKind = "main" | "overlap" | "background";
type VocalLayout = { lane: number; kind: VocalKind; unitLanes?: number[]; rows: number };

type Span = { index: number; start: number; end: number };

function timedWords(line: CreatorLine) {
  const words: Span[] = [];
  line.units.forEach(({ start, end }, index) => {
    if (start !== undefined && end !== undefined && end > start) words.push({ index, start, end });
  });
  if (words.length) return words;
  const span = lineSpan(line);
  if (span && span.end > span.start) words.push({ ...span, index: -1 });
  return words;
}

/**
 * Header rows for each line's words: lead vocals share the top row, a lead
 * line whose words are sung over another's drops to the next free row, and
 * background words stack in start order below those leads. Only timed words
 * count toward overlap unless the line has no individual word timings.
 */
export function vocalLanes(
  lines: CreatorLine[],
  rowCount = Infinity,
): VocalLayout[] {
  const words = lines.map(timedWords);
  const spans: Span[] = [];
  const finishes: number[] = [];
  const bounds = words.map((timed, index) => {
    let start = Infinity, end = -Infinity;
    for (const word of timed) {
      start = Math.min(start, word.start);
      end = Math.max(end, word.end);
    }
    const span = { index, start, end };
    if (timed.length) spans.push(span);
    return span;
  });
  spans.sort((a, b) => a.start - b.start);
  for (const span of spans) finishes.push(Math.max(finishes.at(-1) ?? -Infinity, span.end));

  const lanes = lines.map<VocalLayout>(() => ({ lane: 0, kind: "main", rows: 1 }));
  const leads: number[] = [];
  const backgrounds: number[] = [];
  lines.forEach((line, index) => {
    if (words[index].length) (line.background ? backgrounds : leads).push(index);
  });
  leads.sort((a, b) => words[a][0].start - words[b][0].start);

  const clash = (a: number, b: number) => words[a].some(one =>
    words[b].some(two => one.start < two.end && two.start < one.end));

  // Place leads in first-word order, even when a later word was timed
  // earlier. Prefix maxima let us skip fully finished passages safely.
  const placed = new Set<number>();
  function occupiedLeads(index: number) {
    const { start, end } = bounds[index];
    const occupied = new Set<number>();
    for (let i = upperBound(finishes, start); i < spans.length && spans[i].start < end; i++) {
      const other = spans[i].index;
      if (spans[i].end <= start || !placed.has(other)) continue;
      const lane = lanes[other].lane;
      if (!occupied.has(lane) && clash(index, other)) occupied.add(lane);
    }
    return occupied;
  }
  for (const index of leads) {
    const occupied = occupiedLeads(index);
    let lane = 0;
    while (occupied.has(lane)) lane++;
    lanes[index] = { lane, kind: lane ? "overlap" : "main", rows: 1 };
    placed.add(index);
  }
  const backing = backgrounds.flatMap(index => {
    let under = 0;
    for (const lane of occupiedLeads(index)) under = Math.max(under, lane);
    lanes[index] = { lane: under + 1, kind: "background", unitLanes: [], rows: 1 };
    return words[index].map(word => ({ ...word, line: index }));
  }).sort((a, b) => a.start - b.start || a.line - b.line || a.index - b.index);
  // Work across the entire song so scrolling past an older word's start
  // doesn't move the newer word out from under the pointer.
  const active = new Map<number, number>();
  for (const word of backing) {
    const row = lanes[word.line];
    let lane = row.lane;
    for (const [occupied, end] of active) {
      if (end <= word.start) active.delete(occupied);
      else lane = Math.max(lane, occupied + 1);
    }
    // Long chains of partial overlaps can leave free rows above the last
    // word. Reuse one before pushing a label outside a short spectrogram.
    if (lane >= rowCount) {
      lane = row.lane;
      while (active.has(lane)) lane++;
    }
    active.set(lane, word.end);
    if (word.index < 0) row.lane = lane;
    else (row.unitLanes ??= [])[word.index] = lane;
  }
  compactPassages(spans, lanes);
  return lanes;
}

function compactPassages(spans: Span[], lanes: VocalLayout[]) {
  // Size each overlapping passage independently. Keep the whole vocal line
  // at the same height even when its first or last word scrolls off screen.
  for (let first = 0; first < spans.length;) {
    let end = spans[first].end;
    let next = first;
    const occupied = new Set<number>();
    while (next < spans.length && spans[next].start < end) {
      const span = spans[next++];
      end = Math.max(end, span.end);
      const layout = lanes[span.index];
      if (layout.unitLanes?.length) layout.unitLanes.forEach(lane => occupied.add(lane));
      else occupied.add(layout.lane);
    }
    const order = [...occupied].sort((a, b) => a - b);
    for (; first < next; first++) {
      const layout = lanes[spans[first].index];
      layout.rows = order.length;
      layout.lane = Math.max(0, order.indexOf(layout.lane));
      if (layout.unitLanes) layout.unitLanes = layout.unitLanes.map(lane => order.indexOf(lane));
    }
  }
}
