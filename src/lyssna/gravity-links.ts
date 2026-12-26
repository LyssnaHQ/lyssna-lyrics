import { cubicCommand, GravityLinkTrail, interpolatePoint } from "./gravity-link-trail";
import { LINK_LEAD_MS, MAX_LINK_TRAVEL_MS, type Entity } from "./gravity-timeline";
import { highlighterAnchors, type InkAnchor } from "./highlighter";
import type { Body } from "./space-gravity";

const SVG = "http://www.w3.org/2000/svg";
interface TrailPose {
  entry: { x: number; y: number };
  exit: { x: number; y: number };
  angle: number;
  band: number;
}

interface TrailLink {
  from: Entity;
  to: Entity;
  begin: number;
  finish: number;
  wordAt: number;
  reveal: number;
  size?: string;
  trail?: GravityLinkTrail;
  path?: SVGPathElement;
  geometry?: string;
  dash?: string;
  offset?: string;
}

// Keep scratch storage local to each SVG, including pop-out windows.
class LinkSheet {
  links = new Map<string, TrailLink>();
  drawn = new Map<string, TrailLink>();
  poses = new Map<string, TrailPose>();
  next = new Map<string, TrailLink>();
  incoming = new Set<string>();
  run: TrailLink[] = [];
}

const sheets = new WeakMap<SVGSVGElement, LinkSheet>();

function wordPose(body: Body, word: HTMLElement): TrailPose {
  const angle = body.angle * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const ink = highlighterAnchors.get(word);
  const reach = body.width / 2 - Math.min(body.width / 4, body.height * 0.2);
  const project = (anchor: InkAnchor | undefined, side: -1 | 1) => {
    const x = (anchor ? anchor.x - body.width / 2 : side * reach) * body.scale;
    const y = anchor ? (anchor.y - body.height / 2) * body.scale : 0;
    return { x: body.x + cos * x - sin * y, y: body.y + sin * x + cos * y };
  };
  return {
    entry: project(ink?.entry, -1),
    exit: project(ink?.exit, 1),
    angle,
    band: body.height * body.scale * 0.84,
  };
}

function timeLink(from: Entity, to: Entity, a: TrailPose, b: TrailPose): TrailLink {
  const distance = Math.hypot(b.entry.x - a.exit.x, b.entry.y - a.exit.y);
  const travel = Math.min(MAX_LINK_TRAVEL_MS, Math.max(135, 90 + distance * 1.1));
  const finish = Math.max(from.start + 16, to.start - LINK_LEAD_MS);
  const depart = Math.min(from.start + Math.min(90, (from.end - from.start) * 0.28),
    Math.max(from.start, finish - 70));
  const wordLength = Math.hypot(b.exit.x - b.entry.x, b.exit.y - b.entry.y);
  const curveLength = Math.max(1, distance * 1.2);
  return {
    from, to, finish, reveal: 0,
    begin: Math.max(depart, finish - travel),
    wordAt: Math.min(0.9, Math.max(0.45, curveLength / (curveLength + wordLength))),
  };
}

const coordinates = (point: { x: number; y: number }) =>
  `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;

function trailCurve(link: TrailLink, a: TrailPose, b: TrailPose, fraction: number, dt?: number) {
  const start = a.exit, end = b.entry;
  const reach = Math.min(160, Math.hypot(end.x - start.x, end.y - start.y) * 0.45);
  const swing = ((link.from.seed % 200) / 100 - 1) * Math.PI / 12;
  const out = a.angle, into = b.angle;
  const first = { x: start.x + Math.cos(out + swing) * reach, y: start.y + Math.sin(out + swing) * reach };
  const second = { x: end.x - Math.cos(into - swing) * reach, y: end.y - Math.sin(into - swing) * reach };
  if (dt === undefined) {
    link.trail = undefined;
    return cubicCommand(start, first, second, end, fraction);
  }
  const trail = link.trail ??= new GravityLinkTrail();
  return trail.draw(start, first, second, end, out, into, dt, fraction);
}

const TRAIL_DELAY_MS = 2280;
const MAX_TRAIL_WORDS = 10;

function linkReveal(link: TrailLink, time: number) {
  const progress = Math.min(1, Math.max(0, (time - link.begin) / (link.finish - link.begin)));
  return progress * progress * (3 - 2 * progress);
}

function tailTrim(link: TrailLink, time: number) {
  const begin = Math.max(link.finish, link.from.start + TRAIL_DELAY_MS);
  const end = Math.max(link.finish, link.to.start) + TRAIL_DELAY_MS;
  const progress = Math.max(0, Math.min(1, (time - begin) / Math.max(1, end - begin)));
  return progress * progress * (3 - 2 * progress);
}

/** Split adjacent passes at the same point and tangent under the word.
 *  Separate passes can multiply at crossings without doubling at the joins. */
function paintPass(sheet: SVGSVGElement, link: TrailLink, geometry: string, width: number, trim: number) {
  let path = link.path;
  if (!path) {
    path = sheet.ownerDocument.createElementNS(SVG, "path");
    path.setAttribute("pathLength", "1");
    sheet.append(path);
    link.path = path;
  }
  if (link.geometry !== geometry) {
    link.geometry = geometry;
    path.setAttribute("d", geometry);
  }
  const size = `${width.toFixed(1)}px`;
  const dash = trim > 0 ? `${(1 - trim).toFixed(4)} 2` : "none";
  const offset = trim > 0 ? (-trim).toFixed(4) : "0";
  if (link.size !== size) path.style.strokeWidth = link.size = size;
  if (link.dash !== dash || link.offset !== offset) {
    path.style.strokeDasharray = link.dash = dash;
    path.style.strokeDashoffset = link.offset = offset;
  }
}

export function drawLinks(
  sheet: SVGSVGElement,
  entities: ReadonlyMap<string, Entity>,
  bodies: ReadonlyMap<string, Body & { spawned: boolean }>,
  elements: Map<string, HTMLElement>,
  time: number,
  width: number,
  dt?: number,
) {
  let state = sheets.get(sheet);
  if (!state) sheets.set(sheet, state = new LinkSheet());
  const { poses, next, incoming, drawn, run } = state;
  poses.clear();
  next.clear();
  incoming.clear();
  drawn.clear();
  const pose = (key: string) => {
    const cached = poses.get(key);
    if (cached) return cached;
    const body = bodies.get(key), word = elements.get(key);
    if (!body?.spawned || !word) return;
    const next = wordPose(body, word);
    poses.set(key, next);
    return next;
  };

  if (width > 0) {
    for (const word of elements.keys()) {
      const to = entities.get(word), from = to?.previous;
      if (!to || !from || to.start - time > MAX_LINK_TRAVEL_MS + LINK_LEAD_MS) continue;
      if (time >= Math.max(to.start, from.start + 16) + TRAIL_DELAY_MS) continue;
      const a = pose(from.key), b = pose(to.key);
      if (!a || !b) continue;
      const link = state.links.get(from.key) ?? timeLink(from, to, a, b);
      if (time < link.begin || tailTrim(link, time) >= 1) continue;
      next.set(from.key, link);
      incoming.add(to.key);
    }
  }

  for (const [head, first] of next) {
    if (incoming.has(head)) continue;
    run.length = 0;
    for (let link: TrailLink | undefined = first; link; link = next.get(link.to.key)) {
      link.reveal = linkReveal(link, time);
      run.push(link);
      if (link.reveal < 1) break;
    }
    for (let index = 0; index < run.length; index++) {
      const link = run[index];
      const reveal = link.reveal;
      // Retract the oldest link as the tip approaches the eleventh word.
      const replacement = run[index + MAX_TRAIL_WORDS - 1];
      const countTrim = replacement ? Math.min(1, replacement.reveal / replacement.wordAt) : 0;
      const trim = Math.max(tailTrim(link, time), countTrim);
      if (trim >= 1) continue;
      const a = pose(link.from.key)!;
      const b = pose(link.to.key)!;
      const midpoint = interpolatePoint(a.entry, a.exit, 0.5);
      let geometry = `M${coordinates(midpoint)}L${coordinates(a.exit)}`;
      geometry += trailCurve(link, a, b, Math.min(1, reveal / link.wordAt), dt);
      if (reveal >= link.wordAt) {
        const throughWord = (reveal - link.wordAt) / (1 - link.wordAt);
        const joinsNext = index + 1 < run.length;
        const tip = interpolatePoint(b.entry, b.exit, joinsNext ? 0.5 : throughWord);
        geometry += `L${coordinates(tip)}`;
      }
      // Keep this trail behind the timed pen. A link can retract or
      // disappear mid-word without changing the word's marker shape.
      paintPass(sheet, link, geometry, Math.min(a.band, b.band) * width, trim);
      drawn.set(link.from.key, link);
    }
  }

  for (const [key, link] of state.links) {
    if (!drawn.has(key)) link.path?.remove();
  }
  run.length = 0;
  state.drawn = state.links;
  state.links = drawn;
}
