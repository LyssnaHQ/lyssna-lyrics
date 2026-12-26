/*
 * Space Gravity physics: words drift as bodies in zero gravity.
 *
 * Ported from the pixels-spicy-lyrics fork's Space Gravity mode
 * (src/utils/Lyrics/SpaceGravity.ts, 100.10.54, AGPL-3.0): seeded drift
 * speeds scaled by the line's words per minute, seeded bounces off the play
 * area and obstacles, soft separation between words, a gentle upward pull in
 * the lower half, rotation with damping, a kick opposite to the window's own
 * movement, spawning near each word's place in the line with a spiral search
 * that avoids words already on screen, and a static layout under reduced
 * motion. No DOM access lives here.
 */

import { isEmphasis, type AnimatedWord } from "./lyric-motion";
import type { Word } from "./types";
import { GRAVITY, hash, random, type Body, type Field, type Rect } from "./gravity-body";
import { constrainBody, constraints, placementSolver, playArea } from "./gravity-constraints";

export * from "./gravity-body";
export { constrain, intersects } from "./gravity-constraints";

/** Restores a body whose motion became NaN or infinite. */
function recover(body: Body) {
  const position = Number.isFinite(body.x) && Number.isFinite(body.y),
    velocity = Number.isFinite(body.vx) && Number.isFinite(body.vy),
    rotation = Number.isFinite(body.angle) && Number.isFinite(body.spin);
  if (position && velocity && rotation) return;
  const seed = hash(`${body.lineStart}:${body.order}:${body.bounces}:recovery`);
  const speed = (4.4 + random(seed) * 5.6) * body.speed,
    direction = random(seed + 1) * Math.PI * 2;
  if (!position) {
    body.x = Number.isFinite(body.naturalX) ? body.naturalX : 0;
    body.y = Number.isFinite(body.naturalY) ? body.naturalY : 0;
  }
  if (!velocity) {
    body.vx = Math.cos(direction) * speed;
    body.vy = Math.sin(direction) * speed;
  }
  if (!rotation) {
    body.angle = 0;
    body.spin = (random(seed + 2) * 2 - 1) * 19;
  }
}

/** Smoothed window velocity in CSS pixels per second. */
export interface WindowMotion {
  x?: number;
  y?: number;
  vx: number;
  vy: number;
}
export function trackWindow(
  motion: WindowMotion,
  position: { x: number; y: number } | undefined,
  dt: number,
) {
  if (!position) return;
  if (motion.x !== undefined && motion.y !== undefined) {
    const time = Math.max(dt, 0.001);
    const sampledX = (position.x - motion.x) / time,
      sampledY = (position.y - motion.y) / time;
    motion.vx += (sampledX - motion.vx) * GRAVITY.windowSmoothing;
    motion.vy += (sampledY - motion.vy) * GRAVITY.windowSmoothing;
  }
  motion.x = position.x;
  motion.y = position.y;
}

function throwWords(bodies: Body[], x: number, y: number) {
  for (const body of bodies) {
    body.vx -= x;
    body.vy -= y;
  }
}

/** Advances shown words by dt seconds in small substeps. Words fading out
 * still feel window throws but otherwise stay where they are. */
export function step(
  bodies: Body[],
  dt: number,
  field: Field,
  window: WindowMotion = { vx: 0, vy: 0 },
  exiting: Body[] = [],
) {
  const bounds = constraints(field);
  for (const body of bodies) recover(body);
  let remaining = Math.min(0.1, Math.max(0, dt));
  while (remaining > 0) {
    const delta = Math.min(GRAVITY.maxStep, remaining);
    remaining -= delta;
    if (window.vx || window.vy) {
      // Moving the window throws active and fading words the other way.
      const x = window.vx * GRAVITY.windowImpulse * delta;
      const y = window.vy * GRAVITY.windowImpulse * delta;
      throwWords(bodies, x, y);
      throwWords(exiting, x, y);
    }
    for (let index = 1; index < bodies.length; index++) {
      const a = bodies[index];
      for (let other = 0; other < index; other++) {
        const b = bodies[other];
        let dx = a.x - b.x,
          dy = a.y - b.y;
        const reach = a.radius + b.radius + GRAVITY.separationGap;
        const squaredDistance = dx * dx + dy * dy;
        if (squaredDistance >= reach * reach) continue;
        let distance = Math.sqrt(squaredDistance);
        if (distance < 0.001) {
          const angle =
            random(
              hash(
                `${a.lineStart}:${a.order}:${b.lineStart}:${b.order}:avoidance`,
              ),
            ) *
            Math.PI *
            2;
          dx = Math.cos(angle) * 0.001;
          dy = Math.sin(angle) * 0.001;
          distance = 0.001;
        }
        const nudge =
          ((reach - distance) / reach) * GRAVITY.separationAcceleration * delta;
        const x = (dx / distance) * nudge;
        const y = (dy / distance) * nudge;
        a.vx += x;
        a.vy += y;
        b.vx -= x;
        b.vy -= y;
      }
    }
    const drag = Math.exp(-GRAVITY.highSpeedDrag * delta);
    const damping = Math.exp(-GRAVITY.spinDamping * delta);
    for (const body of bodies) {
      const limit = GRAVITY.maxSpeed * body.speed;
      // Avoid a hypotenuse for ordinary drift. Keep the precise distance
      // around the threshold and for larger velocities.
      if (Math.abs(body.vx) + Math.abs(body.vy) >= limit) {
        const speed = Math.hypot(body.vx, body.vy);
        if (speed > limit) {
          const next = limit + (speed - limit) * drag;
          body.vx = (body.vx / speed) * next;
          body.vy = (body.vy / speed) * next;
        }
      }
      // A hidden stage can briefly have no height during a resize.
      const depth = field.bounds.height > 0 ? body.y / field.bounds.height : 0;
      body.vy -= GRAVITY.upwardAcceleration * Math.max(0, (depth - 0.45) / 0.55) * delta;
      body.x += body.vx * delta;
      body.y += body.vy * delta;
      body.spin *= damping;
      body.angle =
        ((((body.angle + body.spin * delta + 180) % 360) + 360) % 360) - 180;
      constrainBody(body, bounds);
    }
  }
}

/** How deep two rotated word boxes overlap, by separating axes. */
export function spawnOverlap(body: Body, other: Body, normal?: { x: number; y: number }) {
  const clearance = GRAVITY.spawnClearance / 2;
  const aw = (body.width * body.scale) / 2 + clearance,
    ah = (body.height * body.scale) / 2 + clearance,
    bw = (other.width * other.scale) / 2 + clearance,
    bh = (other.height * other.scale) / 2 + clearance;
  const dx = body.x - other.x,
    dy = body.y - other.y;
  // Newly placed neighbors often have no rotation yet. The four
  // separating axes then reduce to the two screen axes.
  if (!normal && body.angle === 0 && other.angle === 0) {
    return Math.max(0, Math.min(aw + bw - Math.abs(dx), ah + bh - Math.abs(dy)));
  }
  const a = (body.angle * Math.PI) / 180,
    b = (other.angle * Math.PI) / 180;
  const aCos = a === 0 ? 1 : Math.cos(a), aSin = a === 0 ? a : Math.sin(a);
  const bCos = Math.cos(b), bSin = Math.sin(b);
  let least = Infinity;
  for (let axis = 0; axis < 4; axis++) {
    const cos = axis < 2 ? aCos : bCos, sin = axis < 2 ? aSin : bSin;
    const x = axis % 2 ? -sin : cos, y = axis % 2 ? cos : sin;
    const reachA =
      aw * Math.abs(aCos * x + aSin * y) + ah * Math.abs(-aSin * x + aCos * y);
    const reachB =
      bw * Math.abs(bCos * x + bSin * y) + bh * Math.abs(-bSin * x + bCos * y);
    const offset = dx * x + dy * y;
    const overlap = reachA + reachB - Math.abs(offset);
    if (overlap <= 0) return 0;
    if (overlap < least) {
      least = overlap;
      if (normal) {
        const sign = offset < 0 ? -1 : 1;
        normal.x = x * sign;
        normal.y = y * sign;
      }
    }
  }
  return least;
}

/** Keep the engine's damping and visualiser impulses. Scale only the angular
 * displacement this frame, unwrapping the engine's +/-180 degree boundary. */
export function adjustRotation(body: Body, before: number, limit: number, speed: number) {
  if (!Number.isFinite(before)) return;
  const delta = (body.angle - before + 540) % 360 - 180;
  const next = Math.max(-limit, Math.min(limit, before)) + delta * speed;
  if (limit >= 180) body.angle = (next + 540) % 360 - 180;
  else if (Math.abs(next) > limit) {
    body.angle = Math.sign(next) * limit;
    body.spin *= -1;
  } else body.angle = next;
}

// The sum of the half-extents bounds the reach at every rotation.
function outOfReach(a: Body, reachA: number, b: Body) {
  const reach = reachA + (b.width + b.height) * b.scale / 2 + 2 * GRAVITY.spawnClearance;
  return Math.abs(a.x - b.x) > reach || Math.abs(a.y - b.y) > reach;
}

/** Resolve contact along the shallowest axis of the rotated text boxes.
 * Reject distant pairs before computing rotations. */
export function bounceWordsApart(bodies: Body[], field: Field) {
  const bounds = constraints(field);
  const normal = { x: 0, y: 0 };
  for (let i = 1; i < bodies.length; i++) {
    const a = bodies[i];
    const reachA = (a.width + a.height) * a.scale / 2;
    for (let j = 0; j < i; j++) {
      const b = bodies[j];
      if (outOfReach(a, reachA, b)) continue;
      const overlap = spawnOverlap(a, b, normal);
      if (!overlap) continue;
      const { x, y } = normal;
      const shift = overlap / 2;
      a.x += shift * x;
      a.y += shift * y;
      b.x -= shift * x;
      b.y -= shift * y;
      const closing = (b.vx - a.vx) * x + (b.vy - a.vy) * y;
      if (closing > 0) {
        const impulse = closing * (1 + GRAVITY.restitution) / 2;
        a.vx += impulse * x;
        a.vy += impulse * y;
        b.vx -= impulse * x;
        b.vy -= impulse * y;
      }
      constrainBody(a, bounds);
      constrainBody(b, bounds);
    }
  }
}

/** Places a new word near its spot in the line, searching a golden-angle
 * spiral outward for room among words already on screen. */
export function spawn(
  body: Body,
  occupied: Body[],
  field: Field,
  reduced = false,
  rand = Math.random,
) {
  const bounds = constraints(field, true);
  const startX = body.naturalX + (rand() * 2 - 1) * body.width * 1.35,
    startY = body.naturalY + (rand() * 2 - 1) * body.height * 1.35;
  const phase = rand() * Math.PI * 2;
  body.x = startX;
  body.y = startY;
  body.angle = 0;
  // With a single choice there is no need to score overlaps.
  if (reduced || !occupied.length) return constrainBody(body, bounds);

  // Trials can bounce off obstacles. Start each with the original velocity.
  const { area } = bounds;
  const reach = Math.hypot(area.right - area.left, area.bottom - area.top);
  const { vx, vy, bounces, scale, radius } = body;
  const constrainTrial = placementSolver(body, bounds);
  const reachA = (body.width + body.height) * body.scale / 2;
  let bestX = startX, bestY = startY, bestOverlap = Infinity;
  for (let attempt = 0; attempt < GRAVITY.spawnAttempts; attempt += 1) {
    const distance = (reach * attempt) / (GRAVITY.spawnAttempts - 1),
      angle = phase + attempt * Math.PI * (3 - Math.sqrt(5));
    const x = startX + Math.cos(angle) * distance;
    const y = startY + Math.sin(angle) * distance;
    body.x = x;
    body.y = y;
    constrainTrial();
    let overlap = 0;
    for (const other of occupied) {
      if (outOfReach(body, reachA, other)) continue;
      overlap += spawnOverlap(body, other) ** 2;
      // A partial sum already at the best score cannot win a tie.
      if (overlap >= bestOverlap) break;
    }
    if (overlap === 0) return;
    if (overlap < bestOverlap) {
      bestX = x;
      bestY = y;
      bestOverlap = overlap;
    }
    body.vx = vx;
    body.vy = vy;
    body.bounces = bounces;
  }
  // Replay the winning placement to retain only its bounces.
  body.x = bestX;
  body.y = bestY;
  if (bestOverlap < Infinity) constrainTrial();
  else {
    body.scale = scale;
    body.radius = radius;
  }
}

export function lineHeight(line: Body[]) {
  let height = -Infinity;
  for (const body of line) height = Math.max(height, body.height);
  return height;
}

/** Reduced motion: shown lines sit centred and still, one row each. */
export function staticLayout(lines: Body[][], field: Field) {
  const bounds = constraints(field);
  const { width, height } = field.bounds;
  const heights = lines.map(lineHeight);
  const total =
    heights.reduce((sum, value) => sum + value, 0) +
    Math.max(0, lines.length - 1) * 12;
  let y = Math.max(GRAVITY.edgePadding, (height - total) / 2);
  lines.forEach((line, index) => {
    const lineWidth =
      line.reduce((sum, body) => sum + body.width, 0) +
      Math.max(0, line.length - 1) * 6;
    let x = Math.max(GRAVITY.edgePadding, (width - lineWidth) / 2);
    for (const body of line) {
      body.x = x + body.width / 2;
      body.y = y + heights[index] / 2;
      body.angle = 0;
      constrainBody(body, bounds);
      x += body.width + 6;
    }
    y += heights[index] + 12;
  });
}

const overlapArea = (rect: Rect | undefined, area: Rect) =>
  rect
    ? Math.max(
        0,
        Math.min(area.right, rect.right) - Math.max(area.left, rect.left),
      ) *
      Math.max(
        0,
        Math.min(area.bottom, rect.bottom) - Math.max(area.top, rect.top),
      )
    : 0;

/** How many lead words fit the play area left free by artwork and credits. */
export function visibleWordCount(field: Field) {
  const area = playArea(field);
  const free = Math.max(
    0,
    (area.right - area.left) * (area.bottom - area.top) -
      overlapArea(field.cover, area) -
      overlapArea(field.footer, area),
  );
  return Math.min(
    GRAVITY.maxVisibleWords,
    Math.max(GRAVITY.minVisibleWords, Math.ceil(free / GRAVITY.areaPerWord)),
  );
}

/** The run of `count` words centred on `anchor` within `total`. */
export function wordWindow(anchor: number, total: number, count: number) {
  if (!total || !Number.isFinite(anchor)) return undefined;
  const size = Math.min(count, total);
  const first = Math.max(
    0,
    Math.min(anchor - Math.floor((size - 1) / 2), total - size),
  );
  return { first, last: first + size - 1 };
}

/** Each word's place when its line is laid out in the play area, as the fork
 * measures lines before floating them: rows wrap at the area's width and
 * duet lines sit at the right. Returns centres relative to the line top. */
export function lineLayout(
  sizes: { width: number; height: number }[],
  width: number,
  opposite = false,
  /** Space between words and rows; spread lines are also centred. */
  gap = 0,
) {
  const places: { x: number; y: number }[] = [];
  let top = 0;
  for (let start = 0; start < sizes.length;) {
    let end = start + 1;
    let { width: rowWidth, height } = sizes[start];
    while (end < sizes.length && rowWidth + gap + sizes[end].width <= width) {
      rowWidth += gap + sizes[end].width;
      height = Math.max(height, sizes[end].height);
      end++;
    }
    if (start) top += gap;
    let x = opposite
      ? Math.max(0, width - rowWidth)
      : gap ? Math.max(0, (width - rowWidth) / 2) : 0;
    for (let i = start; i < end; i++) {
      const size = sizes[i];
      places.push({ x: x + size.width / 2, y: top + size.height / 2 });
      x += size.width + gap;
    }
    top += height;
    start = end;
  }
  return { places, height: top };
}

const DASH_END = /[-‐‑‒–—―]$/u;
const DASH_START = /^[-‐‑‒–—―]/u;

/**
 * One floating piece per hyphen-joined part, like Spicy Lyrics: "eye-eye-eyes"
 * floats as three words. Pieces sung as one timed word share its time by
 * letter count.
 */
export function gravityPieces(group: Word[]) {
  const pieces: {
    text: string;
    start: number;
    end: number;
    words: AnimatedWord[];
  }[] = [];
  let current: Word[] = [];
  const flush = () => {
    if (!current.length) return;
    const text = current
      .map((word) => word.text)
      .join("")
      .trim();
    const start = current[0].start_ms,
      end = current.at(-1)!.end_ms;
    const parts = text.match(/[^-‐‑‒–—―]+[-‐‑‒–—―]*/gu) ?? [text];
    if (current.length > 1 || parts.length < 2) {
      const words = current.map((word, index) =>
        index ? word : { ...word, text: word.text.trimStart() },
      );
      if (text) pieces.push({ text, start, end, words });
    } else {
      const held = isEmphasis(current[0], current[0].text.trimStart());
      const weights = parts.map((part) => Math.max(1, Array.from(part).length));
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      let used = 0;
      parts.forEach((part, index) => {
        const from = start + ((end - start) * used) / total;
        const letterOffset = used;
        used += weights[index];
        const to =
          index === parts.length - 1
            ? end
            : Math.round(start + ((end - start) * used) / total);
        pieces.push({
          text: part,
          start: Math.round(from),
          end: to,
          words: [
            {
              ...current[0],
              text: part,
              start_ms: held ? start : Math.round(from),
              end_ms: held ? end : to,
              letterOffset: held ? letterOffset : undefined,
              letterCount: held ? total : undefined,
            },
          ],
        });
      });
    }
    current = [];
  };
  group.forEach((word, index) => {
    current.push(word);
    const next = group[index + 1];
    if (
      DASH_END.test(word.text.trim()) ||
      (next && DASH_START.test(next.text.trim()))
    )
      flush();
  });
  flush();
  return pieces;
}
