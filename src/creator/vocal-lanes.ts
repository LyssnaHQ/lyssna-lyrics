import { upperBound } from "../timeline";
import { lineSpan, type CreatorLine, type CreatorUnit } from "./ttml-creator-model";

type VocalKind = "main" | "overlap" | "background";
type VocalLayout = { lane: number; kind: VocalKind; unitLanes?: number[]; rows: number };

type Range = { start: number; end: number };
type Span = Range & { index: number };
type VocalSpan = Span & { first: number };
type Timing = Range & { first: number; last?: number; words?: CreatorUnit[] };
const timings = new WeakMap<CreatorLine, Timing>();
const soloLane: VocalLayout = Object.freeze({ lane: 0, kind: "main", rows: 1 });

function positive(unit: CreatorUnit): unit is CreatorUnit & Range {
  return unit.start !== undefined && unit.end !== undefined && unit.end > unit.start;
}

// Most leads cover one continuous interval. Keep the original units for
// backing labels and for exact collision checks when there are gaps.
function timedWords(line: CreatorLine): Timing {
  let start = Infinity, end = -Infinity, first = Infinity;
  let words: CreatorUnit[] | undefined;
  // A missing last start marks an out-of-order run that needs sorting.
  let last: number | undefined = -Infinity;
  for (const unit of line.units) {
    if (!positive(unit)) continue;
    if (last !== undefined) last = unit.start >= last ? unit.start : undefined;
    if (end < start) first = unit.start;
    else if (unit.start > end || unit.end < start) words = line.units;
    start = Math.min(start, unit.start);
    end = Math.max(end, unit.end);
  }
  if (end < start) {
    const span = lineSpan(line);
    if (span && span.end > span.start) {
      last = first = start = span.start;
      end = span.end;
    }
  } else if (line.background) words = line.units;
  const result = { start, end, first, last, words };
  timings.set(line, result);
  return result;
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
  const times = new Array<Timing>(lines.length);
  let previousEnd = -Infinity;
  let stack = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const timing = timings.get(line) ?? timedWords(line);
    times[i] = timing;
    if (stack || timing.end <= timing.start) continue;
    if (line.background || timing.start < previousEnd) stack = true;
    previousEnd = timing.end;
  }
  if (stack) return stackVocals(lines, times, rowCount);
  return new Array<VocalLayout>(lines.length).fill(soloLane);
}

function stackVocals(lines: CreatorLine[], times: Timing[], rowCount: number) {
  const lanes = new Array<VocalLayout>(lines.length);

  const spans: VocalSpan[] = [];
  let ordered = true;
  for (let index = 0; index < lines.length; index++) {
    const { start, end, first } = times[index];
    if (end > start) {
      const span = { index, start, end, first };
      if (spans.length && start < spans[spans.length - 1].start) ordered = false;
      spans.push(span);
    } else lanes[index] = soloLane;
  }
  if (!ordered) spans.sort((a, b) => a.start - b.start);
  // Only lead vocals can displace another line. Index their overlapping
  // ranges independently of the order in which leads are assigned lanes.
  const byStart: VocalSpan[] = [];
  const backgrounds: VocalSpan[] = [];
  const finishes: number[] = [];
  let latest = -Infinity;
  let leadsOrdered = true;
  for (const span of spans) {
    if (lines[span.index].background) backgrounds.push(span);
    else {
      if (span.first !== span.start) leadsOrdered = false;
      byStart.push(span);
      finishes.push(latest = Math.max(latest, span.end));
    }
  }
  // An out-of-order line can begin after its earliest timed word.
  // Preserve document order on ties when assigning leads.
  const leads = leadsOrdered ? byStart : byStart.toSorted((a, b) => a.first - b.first || a.index - b.index);

  // Only a previously placed lead can occupy a lane. Stamp the array
  // with the current line index instead of allocating a set per query.
  const occupied: number[] = [];
  function markLeads({ index, start, end }: Span) {
    let highest = 0;
    for (let i = upperBound(finishes, start); i < byStart.length && byStart[i].start < end; i++) {
      const other = byStart[i].index;
      const row = lanes[other];
      if (!row || byStart[i].end <= start || occupied[row.lane] === index) continue;
      if (clash(times[index], times[other])) {
        occupied[row.lane] = index;
        highest = Math.max(highest, row.lane);
      }
    }
    return highest;
  }
  // Ordered leads usually start after every earlier lead has ended.
  let lastLeadEnd = -Infinity;
  for (const span of leads) {
    if (span.start < lastLeadEnd) markLeads(span);
    lastLeadEnd = Math.max(lastLeadEnd, span.end);
    let lane = 0;
    while (occupied[lane] === span.index) lane++;
    lanes[span.index] = { lane, kind: lane ? "overlap" : "main", rows: 1 };
  }
  if (backgrounds.length) {
    for (const span of backgrounds) {
      const line = span.index;
      lanes[line] = { lane: (leads.length ? markLeads(span) : 0) + 1, kind: "background", unitLanes: [], rows: 1 };
    }
    stackBacking(backgrounds, times, lanes, rowCount);
  }
  compactPassages(spans, lanes);
  return lanes;
}

// Process backing words across the whole song so a scroll never moves
// labels between lanes. Only collect and sort words when starts cross.
function stackBacking(backgrounds: Span[], times: Timing[], lanes: VocalLayout[], rowCount: number) {
  const ends: number[] = [];
  let top = 0;
  function place(line: number, index: number, start: number, end: number) {
    const row = lanes[line];
    while (top && !(ends[top] > start)) top--;
    let lane = Math.max(row.lane, top + 1);
    if (lane >= rowCount) {
      lane = row.lane;
      while (ends[lane] > start) lane++;
    }
    ends[lane] = end;
    top = Math.max(lane, top);
    if (index < 0) row.lane = lane;
    else row.unitLanes![index] = lane;
  }
  const backing: (Span & { line: number })[] = [];
  function collect(line: number, index: number, start: number, end: number) {
    backing.push({ line, index, start, end });
  }
  for (let first = 0; first < backgrounds.length;) {
    const timing = times[backgrounds[first].index];
    let last = timing.last ?? timing.end;
    let next = first + 1;
    while (next < backgrounds.length && backgrounds[next].start <= last) {
      const row = times[backgrounds[next++].index];
      last = Math.max(last, row.last ?? row.end);
    }
    const add = next === first + 1 && timing.last !== undefined ? place : collect;
    for (; first < next; first++) {
      const { index: line, start, end } = backgrounds[first];
      const words = times[line].words;
      if (words) {
        for (let index = 0; index < words.length; index++) {
          const unit = words[index];
          if (positive(unit)) add(line, index, unit.start, unit.end);
        }
      } else add(line, -1, start, end);
    }
    if (!backing.length) continue;
    // Tied starts follow document order even if a later row began earlier.
    backing.sort((a, b) => a.start - b.start || a.line - b.line);
    for (const word of backing) place(word.line, word.index, word.start, word.end);
    backing.length = 0;
  }
}

function intersects(words: CreatorUnit[], range: Range) {
  for (const word of words)
    if (positive(word) && word.start < range.end && range.start < word.end) return true;
  return false;
}

// The outer intervals already intersect when this is called.
function clash(a: Timing, b: Timing) {
  if (!a.words) return !b.words || intersects(b.words, a);
  if (!b.words) return intersects(a.words, b);
  for (const word of a.words)
    if (positive(word) && intersects(b.words, word)) return true;
  return false;
}

function compactPassages(spans: Span[], lanes: VocalLayout[]) {
  // Size each overlapping passage independently. Keep the whole vocal line
  // at the same height even when its first or last word scrolls off screen.
  for (let first = 0; first < spans.length;) {
    let end = spans[first].end;
    if (lanes[spans[first].index].kind === "main" && (first + 1 === spans.length || spans[first + 1].start >= end)) {
      first++;
      continue;
    }
    let next = first;
    const order: number[] = [];
    while (next < spans.length && spans[next].start < end) {
      const span = spans[next++];
      end = Math.max(end, span.end);
      const { unitLanes, lane } = lanes[span.index];
      if (unitLanes?.length) {
        for (const unit of unitLanes) if (unit !== undefined) order[unit] = 1;
      } else order[lane] = 1;
    }
    // Number occupied lanes in ascending order. Leave gaps in a partial
    // word timing array intact so the other labels still use the line lane.
    let rows = 0;
    for (let i = 0; i < order.length; i++) if (order[i]) order[i] = rows++;
    for (; first < next; first++) {
      const layout = lanes[spans[first].index];
      layout.rows = rows;
      layout.lane = order[layout.lane] ?? 0;
      const units = layout.unitLanes;
      if (units && rows < order.length) {
        for (let i = 0; i < units.length; i++) if (units[i] !== undefined) units[i] = order[units[i]];
      }
    }
  }
}
