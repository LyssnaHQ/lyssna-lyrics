// Space Gravity, ported from pixels-spicy-lyrics 100.10.54 (AGPL-3.0).
import { GRAVITY, hash, random, type Body, type Field, type Rect } from "./gravity-body";

type Axis = "x" | "y";
type Hits = Record<Axis, boolean>;
type Exit = "left" | "right" | "top" | "bottom";

function bounce(body: Body, axis: Axis, direction: 1 | -1, hit: Hits) {
  const velocity = axis === "x" ? body.vx : body.vy;
  const set = (value: number) => {
    if (axis === "x") body.vx = value;
    else body.vy = value;
  };
  if (!Number.isFinite(velocity)) return set(0);
  if (velocity * direction >= 0) return;
  // Hitting opposite walls in one solve would amplify forever; stop instead.
  if (hit[axis]) return set(0);
  hit[axis] = true;
  // Most bounces keep their speed; rare ones launch hard.
  const strength =
    GRAVITY.restitution +
    random(hash(`${body.lineStart}:${body.order}:${body.bounces++}`)) ** 2 *
      (GRAVITY.maxRestitution - GRAVITY.restitution);
  set(
    direction *
      Math.min(
        GRAVITY.maxSpeed * GRAVITY.maxRestitution * body.speed,
        Math.abs(velocity) * strength,
      ),
  );
}

export const playArea = (field: Field): Rect =>
  field.area ?? {
    left: 0,
    top: 0,
    right: field.bounds.width,
    bottom: field.bounds.height,
  };

function limits(body: Body, area: Rect, padding: number): Rect {
  const padX = Math.min(
    padding,
    Math.max(0, (area.right - area.left) / 2 - body.radius),
  );
  const padY = Math.min(
    padding,
    Math.max(0, (area.bottom - area.top) / 2 - body.radius),
  );
  return {
    left: area.left + padX + body.radius,
    right: area.right - padX - body.radius,
    top: area.top + padY + body.radius,
    bottom: area.bottom - padY - body.radius,
  };
}

function clampToArea(
  body: Body,
  limit: Rect,
  hit: Hits,
) {
  let changed = false;
  if (body.x < limit.left) {
    body.x = limit.left;
    bounce(body, "x", 1, hit);
    changed = true;
  } else if (body.x > limit.right) {
    body.x = limit.right;
    bounce(body, "x", -1, hit);
    changed = true;
  }
  if (body.y < limit.top) {
    body.y = limit.top;
    bounce(body, "y", 1, hit);
    changed = true;
  } else if (body.y > limit.bottom) {
    body.y = limit.bottom;
    bounce(body, "y", -1, hit);
    changed = true;
  }
  return changed;
}

export function intersects(body: Body, rect: Rect | undefined) {
  if (!rect) return false;
  const dx = body.x - Math.min(rect.right, Math.max(rect.left, body.x));
  if (!(Math.abs(dx) < body.radius)) return false;
  const dy = body.y - Math.min(rect.bottom, Math.max(rect.top, body.y));
  // Only a corner requires the full distance to the nearest point.
  return Math.abs(dy) < body.radius && (dx === 0 || dy === 0 || Math.hypot(dx, dy) < body.radius);
}

const ALL_EXITS: Exit[] = ["left", "right", "top", "bottom"];

/** Pushes a body out through the nearest allowed side of an obstacle. */
function pushOut(
  body: Body,
  rect: Rect | undefined,
  limit: Rect,
  exits: Exit[],
  hit: Hits,
) {
  if (!rect || !intersects(body, rect)) return false;
  // Every exit moves along just one axis. Preserve side order on ties.
  let best: Exit | undefined, distance = Infinity, position = 0;
  for (const side of exits) {
    const x = side === "left" ? rect.left - body.radius
      : side === "right" ? rect.right + body.radius : body.x;
    const y = side === "top" ? rect.top - body.radius
      : side === "bottom" ? rect.bottom + body.radius : body.y;
    if (x < limit.left || x > limit.right || y < limit.top || y > limit.bottom) continue;
    const horizontal = side === "left" || side === "right";
    const shift = Math.abs(horizontal ? x - body.x : y - body.y);
    if (shift < distance) {
      best = side;
      distance = shift;
      position = horizontal ? x : y;
    }
  }
  if (!best) return false;
  if (best === "left" || best === "right") {
    body.x = position;
    bounce(body, "x", best === "left" ? -1 : 1, hit);
  } else {
    body.y = position;
    bounce(body, "y", best === "top" ? -1 : 1, hit);
  }
  return true;
}

/** Radius of the largest free strip beside the artwork. */
function availableRadius(area: Rect, cover?: Rect) {
  const width = area.right - area.left, height = area.bottom - area.top;
  if (
    !cover ||
    cover.right <= area.left ||
    cover.left >= area.right ||
    cover.bottom <= area.top ||
    cover.top >= area.bottom
  ) {
    return Math.min(width, height) / 2;
  }
  const spans = [
    Math.max(0, Math.min(area.right, cover.left) - area.left),
    Math.max(0, area.right - Math.max(area.left, cover.right)),
    Math.max(0, Math.min(area.bottom, cover.top) - area.top),
    Math.max(0, area.bottom - Math.max(area.top, cover.bottom)),
  ];
  return Math.max(
    Math.min(spans[0] / 2, height / 2),
    Math.min(spans[1] / 2, height / 2),
    Math.min(spans[2] / 2, width / 2),
    Math.min(spans[3] / 2, width / 2),
  );
}

// The renderer replaces the field whenever the stage is remeasured.
// All words and substeps on the same stage share the obstacle geometry.
interface Constraints {
  area: Rect;
  radius: number;
  hard: Rect[];
  padded: Rect[];
  footer?: Rect;
}

const byField = new WeakMap<Field, Constraints>();
const byLayout = new WeakMap<Field, Constraints>();
const FOOTER_EXITS: Exit[] = ["left", "right", "top"];

export function constraints(field: Field, spawning = false) {
  // Words first appear in the lyrics column before drifting around artwork.
  const layout = spawning && field.cover && field.layout;
  const cache = layout ? byLayout : byField;
  const cached = cache.get(field);
  if (cached) return cached;
  const area = layout || playArea(field);
  const hard = field.cover ? [field.cover] : [];
  if (field.blockers) hard.push(...field.blockers);
  const gap = GRAVITY.obstacleClearance;
  const padded = hard.map(rect => ({
    left: rect.left - gap,
    top: rect.top - gap,
    right: rect.right + gap,
    bottom: rect.bottom + gap,
  }));
  const result = {
    area, hard, padded, footer: field.footer,
    radius: availableRadius(area, field.cover),
  };
  cache.set(field, result);
  return result;
}

function solve(body: Body, hit: Hits, limit: Rect, obstacles: Rect[], footer: Rect | undefined, footerLimit: Rect) {
  for (let pass = 0; pass < 4; pass++) {
    let changed = clampToArea(body, limit, hit);
    for (const rect of obstacles)
      changed = pushOut(body, rect, limit, ALL_EXITS, hit) || changed;
    if (!pushOut(body, footer, footerLimit, FOOTER_EXITS, hit) && !changed) return true;
  }
  return false;
}

// Between collisions most words need neither a solver nor bounce state.
// Use the full padding here. Narrow gaps fall through to adaptive limits.
function clearOfEdges(body: Body, bounds: Constraints) {
  const { x, y, radius } = body;
  const { area, footer, padded } = bounds;
  const pad = GRAVITY.edgePadding;
  if (x < area.left + pad + radius || x > area.right - pad - radius ||
      y < area.top + pad + radius || y > area.bottom - pad - radius) return false;
  if (intersects(body, footer)) return false;
  for (const rect of padded) if (intersects(body, rect)) return false;
  return true;
}

function fit(body: Body, bounds: Constraints) {
  body.scale = Math.min(1, bounds.radius / body.baseRadius);
  body.radius = body.baseRadius * body.scale;
}

export function constrainBody(body: Body, bounds: Constraints) {
  fit(body, bounds);
  if (!clearOfEdges(body, bounds)) resolveContact(body, bounds, limits(body, bounds.area, GRAVITY.edgePadding));
}

// The spiral search changes position but keeps the same word and stage.
export function placementSolver(body: Body, bounds: Constraints) {
  fit(body, bounds);
  const padded = limits(body, bounds.area, GRAVITY.edgePadding);
  return () => resolveContact(body, bounds, padded);
}

/** Keep the word clear of artwork and controls. Only drop the margins
 * when the padded constraints still leave the word inside an obstacle. */
function resolveContact(body: Body, bounds: Constraints, padded: Rect) {
  const hit = { x: false, y: false };
  if (solve(body, hit, padded, bounds.padded, bounds.footer, padded)) return;
  if (!bounds.hard.some(rect => intersects(body, rect))) {
    clampToArea(body, padded, hit);
    return;
  }
  const hard = limits(body, bounds.area, 0);
  solve(body, hit, hard, bounds.hard, bounds.footer, padded);
  clampToArea(body, hard, hit);
}

export function constrain(body: Body, field: Field) {
  constrainBody(body, constraints(field));
}
