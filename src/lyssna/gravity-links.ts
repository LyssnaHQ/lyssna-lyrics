import { smoothRamp } from "../unit-interval";
import { fixed } from "./motion-format";
import { coordinates, cubicCommand, GravityLinkTrail, interpolatePoint } from "./gravity-link-trail";
import { LINK_LEAD_MS, MAX_LINK_TRAVEL_MS, type Entity } from "./gravity-timeline";
import { highlighterAnchors, type InkAnchor } from "./highlighter";
import type { Body, GravityBody } from "./space-gravity";

const SVG = "http://www.w3.org/2000/svg";
interface TrailPose {
  frame: number;
  changed: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  scale?: number;
  ink?: { entry: InkAnchor; exit: InkAnchor };
  entry: { x: number; y: number };
  exit: { x: number; y: number };
  angle: number;
  band: number;
  center?: string;
  incoming: boolean;
  next: number;
}

interface TrailLink {
  a: TrailPose;
  b: TrailPose;
  from: Entity;
  to: Entity;
  begin: number;
  finish: number;
  wordAt: number;
  reveal: number;
  trim: number;
  size?: string;
  trail?: GravityLinkTrail;
  still?: { reveal: number; joined: boolean };
  path?: SVGPathElement;
  geometry?: string;
  dash?: string;
  offset?: string;
}

// Keep scratch storage local to each SVG, including pop-out windows.
class LinkSheet {
  links = new Map<string, TrailLink>();
  drawn = new Map<string, TrailLink>();
  // Bodies belong to a single word and are discarded when it leaves.
  poses = new WeakMap<Body, TrailPose>();
  frame = 0;
  passes: TrailLink[] = [];
  run: TrailLink[] = [];
}

const sheets = new WeakMap<SVGSVGElement, LinkSheet>();

function wordPose(body: Body, word: HTMLElement, frame: number, pose: TrailPose = {
  entry: { x: 0, y: 0 }, exit: { x: 0, y: 0 },
  frame: 0, changed: true, angle: 0, band: 0, incoming: false, next: -1,
}): TrailPose {
  pose.frame = frame;
  pose.incoming = false;
  pose.next = -1;
  const angle = body.angle * Math.PI / 180;
  const ink = highlighterAnchors.get(word);
  // Anchor pairs are replaced by the painter when the ink changes.
  pose.changed = pose.x !== body.x || pose.y !== body.y || pose.angle !== angle ||
    pose.scale !== body.scale || pose.width !== body.width || pose.height !== body.height ||
    pose.ink !== ink;
  if (!pose.changed) return pose;
  pose.x = body.x;
  pose.y = body.y;
  pose.scale = body.scale;
  pose.width = body.width;
  pose.height = body.height;
  pose.ink = ink;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const reach = body.width / 2 - Math.min(body.width / 4, body.height * 0.2);
  const project = (point: InkAnchor, anchor: InkAnchor | undefined, side: -1 | 1) => {
    const x = (anchor ? anchor.x - body.width / 2 : side * reach) * body.scale;
    const y = anchor ? (anchor.y - body.height / 2) * body.scale : 0;
    point.x = body.x + cos * x - sin * y;
    point.y = body.y + sin * x + cos * y;
  };
  project(pose.entry, ink?.entry, -1);
  project(pose.exit, ink?.exit, 1);
  pose.center = undefined;
  pose.angle = angle;
  pose.band = body.height * body.scale * 0.84;
  return pose;
}

// Adjacent passes meet at the same position under the word.
function center(pose: TrailPose) {
  return pose.center ??= coordinates(interpolatePoint(pose.entry, pose.exit, 0.5));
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
    a, b, from, to, finish, reveal: 0, trim: 0,
    begin: Math.max(depart, finish - travel),
    wordAt: Math.min(0.9, Math.max(0.45, curveLength / (curveLength + wordLength))),
  };
}

function trailCurve(link: TrailLink, fraction: number, dt?: number) {
  const { a, b } = link;
  const start = a.exit, end = b.entry;
  const span = Math.hypot(end.x - start.x, end.y - start.y);
  const reach = Math.min(160, span * 0.45);
  const swing = ((link.from.seed % 200) / 100 - 1) * Math.PI / 12;
  const out = a.angle, into = b.angle;
  const first = { x: start.x + Math.cos(out + swing) * reach, y: start.y + Math.sin(out + swing) * reach };
  const second = { x: end.x - Math.cos(into - swing) * reach, y: end.y - Math.sin(into - swing) * reach };
  if (dt === undefined) {
    link.trail = undefined;
    return cubicCommand(start, first, second, end, fraction);
  }
  const trail = link.trail ??= new GravityLinkTrail();
  return trail.draw(start, first, second, end, out, into, dt, fraction, span);
}

function passGeometry(link: TrailLink, joined: boolean, dt?: number) {
  const { a, b, reveal, wordAt, still } = link;
  // Reduced motion has no spring state. The tail can retract without
  // changing the path, even as the stroke width and dash offset change.
  if (dt === undefined) {
    if (still && link.geometry && still.reveal === reveal && still.joined === joined) return link.geometry;
    link.still = { reveal, joined };
  } else link.still = undefined;

  let geometry = `M${center(a)}L${coordinates(a.exit)}`;
  geometry += trailCurve(link, Math.min(1, reveal / wordAt), dt);
  if (reveal >= wordAt) {
    const tip = joined ? center(b)
      : coordinates(interpolatePoint(b.entry, b.exit, (reveal - wordAt) / (1 - wordAt)));
    geometry += "L" + tip;
  }
  return geometry;
}

const TRAIL_DELAY_MS = 2280;
const MAX_TRAIL_WORDS = 10;

function linkReveal(link: TrailLink, time: number) {
  return smoothRamp((time - link.begin) / (link.finish - link.begin));
}

function tailTrim(link: TrailLink, time: number) {
  const begin = Math.max(link.finish, link.from.start + TRAIL_DELAY_MS);
  const end = Math.max(link.finish, link.to.start) + TRAIL_DELAY_MS;
  return smoothRamp((time - begin) / Math.max(1, end - begin));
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
  const size = `${fixed(width, 1)}px`;
  const dash = trim > 0 ? `${fixed(1 - trim, 4)} 2` : "none";
  const offset = trim > 0 ? fixed(-trim, 4) : "0";
  if (link.size !== size) path.style.strokeWidth = link.size = size;
  if (link.dash !== dash || link.offset !== offset) {
    path.style.strokeDasharray = link.dash = dash;
    path.style.strokeDashoffset = link.offset = offset;
  }
}

export function drawLinks(
  sheet: SVGSVGElement,
  entities: ReadonlyMap<string, Entity>,
  bodies: ReadonlyMap<string, GravityBody>,
  elements: Map<string, HTMLElement>,
  time: number,
  width: number,
  dt?: number,
) {
  let state = sheets.get(sheet);
  if (!state) sheets.set(sheet, state = new LinkSheet());
  const { poses, passes, drawn, run } = state;
  const frame = ++state.frame;
  passes.length = 0;
  drawn.clear();
  const pose = (key: string) => {
    const body = bodies.get(key);
    if (body?.entryFrame === undefined) return;
    const cached = poses.get(body);
    if (cached?.frame === frame) return cached;
    const word = elements.get(key);
    if (!word) return;
    const next = wordPose(body, word, frame, cached);
    if (!cached) poses.set(body, next);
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
      if (time < link.begin) continue;
      link.trim = tailTrim(link, time);
      if (link.trim >= 1) continue;
      // Each word has at most one predecessor and one successor.
      // Index this frame's passes on the poses we already share at joins.
      // Only drawn links survive a frame, so both endpoints must still
      // match their last projection to reuse the reduced-motion path.
      if (link.still && (a.changed || b.changed || link.a !== a || link.b !== b)) link.still = undefined;
      link.a = a;
      link.b = b;
      a.next = passes.length;
      b.incoming = true;
      passes.push(link);
    }
  }

  for (const first of passes) {
    if (first.a.incoming) continue;
    run.length = 0;
    for (let pass = first; ; pass = passes[pass.b.next]) {
      pass.reveal = linkReveal(pass, time);
      run.push(pass);
      if (pass.reveal < 1 || pass.b.next < 0) break;
    }
    for (let index = 0; index < run.length; index++) {
      const link = run[index];
      // Retract the oldest link as the tip approaches the eleventh word.
      const replacement = run[index + MAX_TRAIL_WORDS - 1];
      const countTrim = replacement ? Math.min(1, replacement.reveal / replacement.wordAt) : 0;
      const trim = Math.max(link.trim, countTrim);
      if (trim >= 1) continue;
      const { a, b } = link;
      const geometry = passGeometry(link, index + 1 < run.length, dt);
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
