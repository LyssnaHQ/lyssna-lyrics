import { fixed } from "./motion-format";
import { inkAt, type Piece } from "./highlighter-timing";

/** Ink strength (its opacity) for a stretch drawn `widthEm` wide in
 *  `durationMs`: a slow pen leaves more ink, a quick one less. */
export function inkAlpha(widthEm: number, durationMs: number) {
  const speed = widthEm / Math.max(0.05, durationMs / 1000);
  return Math.min(0.8, Math.max(0.66, 0.8 - 0.016 * speed));
}

/** How much darker the ink turns over a stretch drawn `widthEm` wide in
 *  `durationMs`, 0 to 0.42: a pen that lingers soaks in and deepens the
 *  colour, a quick one leaves it light. */
export function inkDepth(widthEm: number, durationMs: number) {
  const speed = widthEm / Math.max(0.05, durationMs / 1000);
  return Math.min(0.42, Math.max(0, 0.42 - 0.05 * speed));
}

const MIN_REST = 150;
const SOAK_TIME = 700;

/** How strong a mark the pen leaves resting between two stretches when the
 *  singing pauses, 0 to 1: it grows the longer the pen rests. */
export function restMark(before: Piece, after: Piece, time: number) {
  const rest = Math.min(time, after.start_ms) - before.end_ms;
  return after.start_ms - before.end_ms < MIN_REST || rest <= 0
    ? 0
    : Math.min(1, rest / SOAK_TIME);
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** One piece's place, in the line's own pixels, and its ink strength. */
export interface Stretch extends Box {
  index: number;
  alpha: number;
  depth: number;
}

/** A row's stroke: where it sits and where along the pen's path (all rows
 *  end to end) it begins. */
export interface Lane extends Box {
  start: number;
  stretches: Stretch[];
  tilt?: { seed: number; degrees: string; cos: number; sin: number };
  shade?: { offset: number; time: number; css: string };
  mask?: { offset: number; from: number; until: number; css: string };
}

export interface Layout {
  lanes: Lane[];
  length: number;
  em: number;
  spans: readonly HTMLElement[];
  motions: WeakMap<Node, { scale: number; x: number; y: number } | null>;
  inkOrigin?: { x: number; y: number };
}

/** Measures the unanimated rows and pieces once per layout. The ink can
 *  follow syllable transforms without measuring the text again. */
export function measure(root: HTMLElement, spans: readonly HTMLElement[], pieces: Piece[], floating: boolean): Layout {
  const style = getComputedStyle(root);
  const em = parseFloat(style.fontSize) || 16;
  const rtl = !floating && style.direction === "rtl";
  const rowWidth = rtl ? root.clientWidth : 0;
  const lanes: Lane[] = [];
  for (let index = 0; index < spans.length; index++) {
    const span = spans[index];
    const width = span.offsetWidth;
    if (width < 0.5) continue;
    const left = rtl ? rowWidth - span.offsetLeft - width : span.offsetLeft;
    const right = left + width;
    const top = span.offsetTop;
    const bottom = top + span.offsetHeight;
    const duration = pieces[index].end_ms - pieces[index].start_ms;
    const stretch: Stretch = {
      index, left, right, top, bottom,
      alpha: inkAlpha(width / em, duration),
      depth: inkDepth(width / em, duration),
    };
    let lane: Lane | undefined;
    for (const row of lanes) {
      if (Math.abs(row.top - top) < (bottom - top) / 2) {
        lane = row;
        break;
      }
    }
    if (lane) {
      lane.left = Math.min(lane.left, left);
      lane.right = Math.max(lane.right, right);
      lane.bottom = Math.max(lane.bottom, bottom);
      lane.stretches.push(stretch);
    } else lanes.push({ ...stretch, start: 0, stretches: [stretch] });
  }
  lanes.sort((a, b) => a.top - b.top);
  let length = 0;
  for (const lane of lanes) {
    lane.start = length;
    length += lane.right - lane.left;
  }
  const inkOrigin = floating ? { x: root.offsetLeft, y: root.offsetTop } : undefined;
  return { lanes, length, em, spans, inkOrigin, motions: new WeakMap() };
}

/** How far along the pen's path the tip is at `time`. */
export function pathAt(layout: Layout, pieces: Piece[], time: number) {
  if (time === -Infinity) return 0;
  let reached = 0;
  for (const lane of layout.lanes) {
    let previous: Stretch | undefined;
    for (const piece of lane.stretches) {
      const timing = pieces[piece.index];
      const start = lane.start + piece.left - lane.left;
      if (time < timing.start_ms) {
        if (!previous || start <= reached) return reached;
        const gap = start - reached;
        const depart = Math.max(pieces[previous.index].end_ms, timing.start_ms - Math.min(110, 20 + gap * 2));
        const progress = Math.max(0, (time - depart) / Math.max(1, timing.start_ms - depart));
        return reached + gap * progress * progress * (3 - 2 * progress);
      }
      if (time < timing.end_ms) {
        return start + (piece.right - piece.left) * inkAt(timing, time);
      }
      reached = lane.start + piece.right - lane.left;
      previous = piece;
    }
  }
  return layout.length;
}

// Masks and shading share a small set of CSS opacities. Cache only the
// thousandths we draw. Let toFixed resolve ambiguous decimal midpoints.
const inkColors: string[] = [];
function inkColor(alpha: number) {
  const scaled = alpha * 1000;
  const index = Math.round(scaled);
  if (index - scaled === 0.5) return ", rgb(0 0 0 / " + alpha.toFixed(3) + ") ";
  return inkColors[index] ??= ", rgb(0 0 0 / " + fixed(alpha, 3) + ") ";
}

function gradient(stops: [number, number][]) {
  stops.sort((a, b) => a[0] - b[0]);
  if (stops.length === 1) stops.push([stops[0][0] + 1, stops[0][1]]);
  let css = "linear-gradient(90deg";
  for (const [x, alpha] of stops)
    css += inkColor(alpha) + fixed(x, 1) + "px";
  return css + ")";
}

/** The ink along one row, as a mask in that row's own pixels: each
 *  stretch's strength by its pen speed, stronger where the pen rested. */
export function laneMask(
  lane: Lane,
  offset: number,
  pieces: Piece[],
  em: number,
  time: number,
) {
  // Only a resting tip changes the mask. Bound reuse in both directions
  // so seeking back across a pause immediately removes its mark.
  const cached = lane.mask;
  if (cached && cached.offset === offset && time >= cached.from && time <= cached.until)
    return cached.css;
  let from = -Infinity;
  let until = Infinity;
  const stops: [number, number][] = [];
  for (const stretch of lane.stretches) {
    stops.push([(stretch.left + stretch.right) / 2 - offset, stretch.alpha]);
    const next = pieces[stretch.index + 1];
    const piece = pieces[stretch.index];
    if (!next || next.start_ms - piece.end_ms < MIN_REST) continue;
    const finish = Math.min(next.start_ms, piece.end_ms + SOAK_TIME);
    if (time <= piece.end_ms) until = Math.min(until, piece.end_ms);
    else if (time >= finish) from = Math.max(from, finish);
    else from = until = time;
    const rest = restMark(piece, next, time);
    if (rest) {
      const at = stretch.right - offset,
        peak = Math.min(0.92, stretch.alpha + 0.2 * rest);
      stops.push(
        [at - 0.3 * em, stretch.alpha],
        [at - 0.1 * em, peak],
        [at + 0.05 * em, peak],
      );
    }
  }
  // A little extra ink where the pen first touches down.
  const first = lane.stretches[0];
  if (first)
    stops.push([
      first.left - offset + 0.06 * em,
      Math.min(0.92, first.alpha + 0.08),
    ]);
  const css = gradient(stops) + ", " + WAVER;
  lane.mask = { offset, from, until, css };
  return css;
}

/** How dark the ink has turned along one row, as a shading gradient in
 *  the row's own pixels. Slow stretches turn darker than quick ones, ink
 *  soaks in darker the longer it has been down, so a held word darkens as
 *  it is drawn, and a rest between words soaks in darker still. */
export function laneShade(
  lane: Lane,
  offset: number,
  pieces: Piece[],
  em: number,
  time: number,
) {
  const cached = lane.shade;
  if (cached && cached.offset === offset && cached.time === time) return cached.css;
  const stops: [number, number][] = [];
  for (const stretch of lane.stretches) {
    const piece = pieces[stretch.index];
    if (time <= piece.start_ms) continue;
    // Ink soaks in over the time since the pen reached the stretch.
    const soaked = 1 - Math.exp(-(time - piece.start_ms) / SOAK_TIME);
    const depth = stretch.depth * soaked;
    stops.push([(stretch.left + stretch.right) / 2 - offset, depth]);
    const next = pieces[stretch.index + 1];
    const rest = next ? restMark(piece, next, time) : 0;
    if (rest) {
      const at = stretch.right - offset;
      stops.push(
        [at - 0.3 * em, depth],
        [at - 0.08 * em, Math.min(0.55, depth + 0.25 * rest)],
        [at + 0.04 * em, Math.min(0.55, depth + 0.25 * rest)],
      );
    }
  }
  const css = stops.length ? gradient(stops) : "none";
  lane.shade = { offset, time, css };
  return css;
}

/** The felt tip's edges never run quite straight: a gently wavering band
 *  shape, tiled along the row at a fixed size so it never stretches. */
const WAVER = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'><path d='M0 2C14 1 32 3 50 1.5S86 1 100 2L100 98C86 99 66 97 50 98.5S14 99 0 98Z'/></svg>",
)}")`;
