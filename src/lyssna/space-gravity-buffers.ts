import type { Body, Field, Rect } from "./space-gravity";

// The desktop engine uses this exact f64 sequence for every body.
// Direct property access keeps the frame loop independent of string lookups.
export const VALUES = 18;

export function pack(bodies: Body[], buffer?: Float64Array) {
  const length = bodies.length * VALUES;
  const values = buffer?.length === length ? buffer : new Float64Array(length);
  let at = 0;
  for (const body of bodies) {
    values[at++] = body.seed;
    values[at++] = body.lineStart;
    values[at++] = body.order;
    values[at++] = body.x;
    values[at++] = body.y;
    values[at++] = body.vx;
    values[at++] = body.vy;
    values[at++] = body.angle;
    values[at++] = body.spin;
    values[at++] = body.bounces;
    values[at++] = body.speed;
    values[at++] = body.width;
    values[at++] = body.height;
    values[at++] = body.baseRadius;
    values[at++] = body.radius;
    values[at++] = body.scale;
    values[at++] = body.naturalX;
    values[at++] = body.naturalY;
  }
  return values;
}

/** Update bodies in place, preserving extra view state. */
export function unpack(bodies: Body[], values: ArrayLike<number>, at = 0) {
  for (const body of bodies) {
    body.seed = values[at++];
    body.lineStart = values[at++];
    body.order = values[at++];
    body.x = values[at++];
    body.y = values[at++];
    body.vx = values[at++];
    body.vy = values[at++];
    body.angle = values[at++];
    body.spin = values[at++];
    body.bounces = values[at++];
    body.speed = values[at++];
    body.width = values[at++];
    body.height = values[at++];
    body.baseRadius = values[at++];
    body.radius = values[at++];
    body.scale = values[at++];
    body.naturalX = values[at++];
    body.naturalY = values[at++];
  }
}

const rectValues = (rect: Rect | undefined) =>
  rect ? [rect.left, rect.top, rect.right, rect.bottom] : [NaN, NaN, NaN, NaN];

// Each measurement creates a fresh field. The WASM bindings copy these
// inputs synchronously, so frames between measurements can reuse them.
interface FrameBuffers {
  geometry: Float64Array;
  active?: Float64Array;
  exiting?: Float64Array;
}

const frameBuffers = new WeakMap<Field, FrameBuffers>();

export function buffersFor(field: Field): FrameBuffers {
  let buffers = frameBuffers.get(field);
  if (!buffers) {
    buffers = { geometry: fieldValues(field) };
    frameBuffers.set(field, buffers);
  }
  return buffers;
}

function fieldValues(field: Field) {
  return Float64Array.from([
    field.bounds.width,
    field.bounds.height,
    ...rectValues(field.area),
    ...rectValues(field.layout),
    ...rectValues(field.cover),
    ...rectValues(field.footer),
    ...(field.blockers ?? []).flatMap(rectValues),
  ]);
}
