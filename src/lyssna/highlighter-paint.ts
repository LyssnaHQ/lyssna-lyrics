import { fixed } from "./motion-format";
import { laneMask, laneShade, type Lane, type Layout, type Stretch } from "./highlighter-layout";
import type { Piece } from "./highlighter-timing";

/** Small steady variations per row, so strokes look drawn by hand. */
function wobble(seed: number) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value) - 0.5;
}

export type InkAnchor = { x: number; y: number };
export const highlighterAnchors = new WeakMap<HTMLElement, { entry: InkAnchor; exit: InkAnchor }>();
const INK_SKEW = -8;
const INK_SKEW_TANGENT = Math.tan(INK_SKEW * Math.PI / 180);
const INK_LEAD_EM = 0.16;
const INK_TAIL_EM = 0.1;

const laneTilt = (seed: number) => fixed(wobble(seed) * 0.6, 2);

function stretchMotion(layout: Layout, stretch: Stretch) {
  const span = layout.spans[stretch.index];
  const cached = layout.motions.get(span);
  if (cached !== undefined) return cached;
  const { style } = span;
  const scale = Number(style.scale) || 1;
  const translate = style.translate;
  const lift = (parseFloat(translate.slice(translate.lastIndexOf(" ") + 1)) || 0) * layout.em;
  if (Math.abs(lift) <= 0.2 && Math.abs(scale - 1) <= 0.004) {
    layout.motions.set(span, null);
    return null;
  }
  const pivotX = (stretch.left + stretch.right) / 2;
  const pivotY = stretch.top * 0.25 + stretch.bottom * 0.75;
  const motion = { scale, x: pivotX * (1 - scale), y: lift + pivotY * (1 - scale) };
  layout.motions.set(span, motion);
  return motion;
}

/** Links attach to the full word, so the sync highlight can sweep over it
 *  without pulling either end of the trail across the text. */
function fullInkAnchor(layout: Layout, lane: Lane, seed: number, entry: boolean): InkAnchor {
  const { em, inkOrigin } = layout;
  const left = lane.left - INK_LEAD_EM * em;
  const width = lane.right - left + INK_TAIL_EM * em;
  const overlap = Math.min(0.24 * em, width / 2);
  const height = (lane.bottom - lane.top) * 0.84;
  const y = height / 2;
  const x = (entry ? overlap : width - overlap) + INK_SKEW_TANGENT * y;
  const angle = Number(laneTilt(seed)) * Math.PI / 180;
  const motion = stretchMotion(layout, entry ? lane.stretches[0] : lane.stretches.at(-1)!);
  const scale = motion?.scale ?? 1;
  return {
    x: (inkOrigin?.x ?? 0) + (left + Math.cos(angle) * x - Math.sin(angle) * y) * scale + (motion?.x ?? 0),
    y: (inkOrigin?.y ?? 0) + (lane.top + (lane.bottom - lane.top) * 0.09 + Math.sin(angle) * x + Math.cos(angle) * y) * scale + (motion?.y ?? 0),
  };
}

export function setFloatingAnchors(word: HTMLElement, layout: Layout, seed: number) {
  const last = layout.lanes.length - 1;
  if (last < 0) highlighterAnchors.delete(word);
  else highlighterAnchors.set(word, {
    entry: fullInkAnchor(layout, layout.lanes[0], seed, true),
    exit: fullInkAnchor(layout, layout.lanes[last], seed + last, false),
  });
}

type InkSection = {
  from: number;
  to: number;
  motion: ReturnType<typeof stretchMotion>;
};

type InkEdge = { x: number; top: number; bottom: number };

/** Draw one outline through the painted sections. At a join the band bends
 *  from one syllable's height to the next without drawing overlapping caps. */
function movingOutline(sections: InkSection[], left: number, top: number, tall: number,
  full: number, end: number, angle: number, em: number) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const bands = sections.map(({ from, to, motion }) => {
    const scale = motion?.scale ?? 1;
    // Express the syllable's transform in the rotated and skewed row's space.
    const x = (motion?.x ?? 0) + left * (scale - 1);
    const y = (motion?.y ?? 0) + top * (scale - 1);
    const dy = -sin * x + cos * y;
    const dx = cos * x + sin * y - INK_SKEW_TANGENT * dy;
    return { from, to, dx, scale, top: dy, bottom: dy + tall * scale };
  });
  const edge = ({ dx, scale, top, bottom }: typeof bands[number], at: number): InkEdge =>
    ({ x: at * scale + dx, top, bottom });
  const first = edge(bands[0], bands[0].from);
  const edges = [first];
  const add = (edge: InkEdge) => {
    const last = edges.at(-1)!;
    const x = Math.max(last.x, edge.x);
    if (x > last.x || edge.top !== last.top || edge.bottom !== last.bottom) {
      edges.push({ ...edge, x });
    }
  };
  let tipInJoin = false;
  for (let index = 1; index < bands.length; index++) {
    const before = bands[index - 1], after = bands[index];
    if (before.top === after.top && before.bottom === after.bottom && before.dx === after.dx) continue;
    const cut = after.from;
    const spread = Math.min(0.32 * em, (cut - before.from) * 0.4, (after.to - cut) * 0.4);
    if (end <= cut - spread) break;
    const a = edge(before, cut - spread);
    const b = edge(after, cut + spread);
    add(a);
    const blend = (t: number) => {
      const eased = t * t * (3 - 2 * t);
      add({
        x: a.x + (Math.max(a.x, b.x) - a.x) * t,
        top: a.top + (b.top - a.top) * eased,
        bottom: a.bottom + (b.bottom - a.bottom) * eased,
      });
    };
    const progress = Math.min(1, (end - cut + spread) / (2 * spread));
    for (let step = 0.25; step < progress; step += 0.25) blend(step);
    blend(progress);
    if (progress < 1) {
      tipInJoin = true;
      break;
    }
  }
  if (!tipInJoin) add(edge(bands.findLast((band) => band.from < end)!, end));
  const tip = edges.at(-1)!;

  const x = Math.min(0, first.x);
  let y = 0;
  let bottom = tall;
  for (const edge of edges) {
    y = Math.min(y, edge.top);
    bottom = Math.max(bottom, edge.bottom);
  }
  const width = Math.max(full, tip.x) - x;
  const height = bottom - y;
  const startRadius = Math.min(0.14 * em, ((edges[1] ?? tip).x - first.x) / 2, (first.bottom - first.top) / 2);
  const endRadius = Math.min(0.14 * em, (tip.x - (edges.at(-2) ?? first).x) / 2, (tip.bottom - tip.top) / 2);
  let upper = "";
  let lower = "";
  for (let i = 1; i < edges.length - 1; i++) {
    const edge = edges[i];
    const line = "L" + fixed(edge.x - x, 2) + " ";
    upper += line + fixed(edge.top - y, 2);
    lower = line + fixed(edge.bottom - y, 2) + lower;
  }

  // Traverse the tip downwards and the start upwards to close the outline.
  function cap(edge: InkEdge, radius: number, direction: 1 | -1) {
    const outer = fixed(edge.x - x, 2);
    const inner = fixed(edge.x - direction * radius - x, 2);
    const a = direction === 1 ? edge.top : edge.bottom;
    const b = direction === 1 ? edge.bottom : edge.top;
    const from = fixed(a - y, 2), to = fixed(b - y, 2);
    return "L" + inner + " " + from + "Q" + outer + " " + from + " "
      + outer + " " + fixed(a + direction * radius - y, 2)
      + "L" + outer + " " + fixed(b - direction * radius - y, 2)
      + "Q" + outer + " " + to + " " + inner + " " + to;
  }
  const open = "M" + fixed(first.x + startRadius - x, 2) + " " + fixed(first.top - y, 2);
  const turn = cap(tip, endRadius, 1);
  const close = cap(first, startRadius, -1) + "Z";
  return { x, y, width, height, tip, clip: `path("${open}${upper}${turn}${lower}${close}")` };
}

// Keep the last CSS inputs on the generated band. Reading them back from
// CSSOM would compare against normalized gradients and mask positions.
const bandPaint = new WeakMap<HTMLElement, { mask: string; size: string; place: string; shade: string }>();

/** Shows the ink revealed up to `path`, bending the band under moving words. */
export function paint(
  ink: HTMLElement,
  layout: Layout,
  pieces: Piece[],
  path: number,
  time: number,
  seed: number,
) {
  const { em } = layout;
  const lead = INK_LEAD_EM * em,
    tail = INK_TAIL_EM * em,
    nib = 0.42 * em;
  const { lanes } = layout;
  let shown = 0;
  while (shown < lanes.length && path > lanes[shown].start + 0.5) shown++;
  while (ink.children.length > shown) ink.lastChild!.remove();
  for (let index = 0; index < shown; index++) {
    const lane = lanes[index];
    const row =
      (ink.children[index] as HTMLElement | undefined) ??
      ink.appendChild(document.createElement("span"));
    const tip =
      (row.firstElementChild as HTMLElement | null) ??
      row.appendChild(document.createElement("span"));
    if (!tip.className) tip.className = "highlighter-tip";
    const band = (row.children[1] as HTMLElement | undefined) ?? row.appendChild(document.createElement("span"));
    if (!band.className) band.className = "highlighter-stroke";
    const width = lane.right - lane.left,
      height = lane.bottom - lane.top;
    const reveal = Math.max(0, Math.min(width, path - lane.start));
    const left = lane.left - lead,
      full = width + lead + tail,
      top = lane.top + height * 0.09,
      tall = height * 0.84;
    // The ink's edge sits exactly on the letter being sung. Its margins
    // grow in over the first and last half em, so a row starts from
    // nothing and ends without a hop.
    const ramp = 0.5 * em;
    const opening = lead * Math.min(1, reveal / ramp),
      closing = tail * Math.max(0, Math.min(1, (reveal - width + ramp) / ramp));
    const end = lead + reveal + closing;
    // A hand drifts a little across a row.
    const tilt = laneTilt(seed + index),
      angle = Number(tilt) * Math.PI / 180;
    const stroke = `translate(${left}px, ${top}px) rotate(${tilt}deg) skewX(${INK_SKEW}deg)`;
    const start = lead - opening;
    const sections: InkSection[] = [];
    let moving = false;
    for (let slot = 0; slot < lane.stretches.length; slot++) {
      const stretch = lane.stretches[slot];
      const previous = lane.stretches[slot - 1], next = lane.stretches[slot + 1];
      const from = previous ? (previous.right + stretch.left) / 2 - left : start;
      if (from >= end + 0.32 * em) break;
      const to = next ? (stretch.right + next.left) / 2 - left : full;
      if (to <= from) continue;
      const motion = stretchMotion(layout, stretch);
      if (motion) moving = true;
      sections.push({ from, to, motion });
    }
    const outline = moving
      ? movingOutline(sections, left, top, tall, full, end, angle, em)
      : undefined;
    const origin = left + (outline?.x ?? 0);
    const shade = laneShade(lane, origin, pieces, em, time);
    const mask = laneMask(lane, origin, pieces, em, time);
    const size = `100% 100%, ${fixed(2.8 * em, 1)}px 100%`;
    const place = `0 0, ${fixed((wobble(seed - index) + 0.5) * 2.8 * em, 1)}px 0`;
    band.style.transform = outline ? `${stroke} translate(${outline.x}px, ${outline.y}px)` : stroke;
    band.style.width = `${outline?.width ?? full}px`;
    band.style.height = `${outline?.height ?? tall}px`;
    band.style.clipPath = outline?.clip
      ?? `inset(0 ${fixed(Math.max(0, full - end), 1)}px 0 ${fixed(start, 1)}px round ${fixed(0.14 * em, 1)}px)`;
    const previous = bandPaint.get(band);
    if (previous?.shade !== shade) band.style.setProperty("--shade", shade);
    if (previous?.mask !== mask) band.style.maskImage = band.style.webkitMaskImage = mask;
    if (previous?.size !== size) band.style.maskSize = band.style.webkitMaskSize = size;
    if (previous?.place !== place) band.style.maskPosition = band.style.webkitMaskPosition = place;
    if (previous) {
      previous.shade = shade;
      previous.mask = mask;
      previous.size = size;
      previous.place = place;
    } else {
      bandPaint.set(band, { mask, size, place, shade });
    }
    // The tip rides just past the ink's edge, so a finished word ends with
    // the tip after its last letter rather than on it.
    const tipHeight = outline ? outline.tip.bottom - outline.tip.top : tall;
    const nibWidth = nib * (tipHeight / tall);
    const along = (outline?.tip.x ?? end) - nibWidth * (0.12 / 0.42);
    tip.style.transform = `${stroke} translate(${along}px, ${outline?.tip.top ?? 0}px)`;
    tip.style.width = `${nibWidth}px`;
    tip.style.height = `${tipHeight}px`;
    tip.style.setProperty(
      "--tip-opacity",
      `${Math.min(1, (opening + reveal) / nibWidth)}`,
    );
    // Only the row being drawn keeps its tip; a finished row's fades out
    // as the pen moves on, rather than vanishing.
    tip.classList.toggle("lifted", index !== shown - 1);
  }
}
