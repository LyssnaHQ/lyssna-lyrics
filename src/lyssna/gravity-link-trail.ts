import { fixed } from "./motion-format";
import { Spring } from "./motion-springs";

type Point = { x: number; y: number };
type Knot = { x: Spring; y: Spring };
const segments = 6;
const coupling = 0.78;

// Every frame samples the same interior parameters on a different curve.
const weights = Array.from({ length: segments + 1 }, (_, index) => {
  const t = index / segments, u = 1 - t;
  return { a: u ** 3, b: 3 * u ** 2 * t, c: 3 * u * t ** 2, d: t ** 3 };
});
const pointList = () => weights.map(() => ({ x: 0, y: 0 }));

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const coordinates = ({ x, y }: Point) => `${fixed(x, 1)} ${fixed(y, 1)}`;

export function interpolatePoint(a: Point, b: Point, fraction: number): Point {
  return { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction };
}

/** A cubic prefix that starts where the existing stroke ends. */
export function cubicCommand(start: Point, first: Point, second: Point, end: Point, fraction: number) {
  if (fraction <= 0) return "";
  if (fraction >= 1) return `C${coordinates(first)} ${coordinates(second)} ${coordinates(end)}`;
  const left = interpolatePoint(start, first, fraction);
  const middle = interpolatePoint(first, second, fraction);
  const right = interpolatePoint(second, end, fraction);
  const control = interpolatePoint(left, middle, fraction);
  const tip = interpolatePoint(control, interpolatePoint(middle, right, fraction), fraction);
  return `C${coordinates(left)} ${coordinates(control)} ${coordinates(tip)}`;
}

/** Neighbouring spring knots pass motion along the trail while the ends
 *  stay fixed to the ink. The original curve is its resting shape. */
export class GravityLinkTrail {
  #knots?: Knot[];
  #rest = pointList();
  #points = pointList();
  #lengths = new Array<number>(segments);

  draw(start: Point, first: Point, second: Point, end: Point,
    out: number, into: number, dt: number, fraction: number, span: number) {
    const rest = this.#rest, points = this.#points, lengths = this.#lengths;
    rest[0] = points[0] = start;
    rest[segments] = points[segments] = end;
    for (let i = 1; i < segments; i++) {
      const { a, b, c, d } = weights[i];
      rest[i].x = a * start.x + b * first.x + c * second.x + d * end.x;
      rest[i].y = a * start.y + b * first.y + c * second.y + d * end.y;
    }
    if (!this.#knots) {
      this.#knots = [];
      for (let i = 1; i < segments; i++) {
        const { x, y } = rest[i];
        points[i].x = x;
        points[i].y = y;
        this.#knots.push({ x: new Spring(x, 4, 0.57), y: new Spring(y, 4, 0.57) });
      }
    }
    const knots = this.#knots;
    const slack = Math.max(4, Math.min(56, span * 0.21));
    // Keep the exact distance check near both bounds to avoid rounding changes.
    const innerLimit = slack * slack * 0.99;

    // Read all neighbours from the same frame so the ripple can travel in either direction.
    for (let index = 1; index < segments; index++) {
      const knot = knots[index - 1], base = rest[index];
      const before = points[index - 1], after = points[index + 1];
      const previousBase = rest[index - 1], nextBase = rest[index + 1];
      knot.x.goal = base.x + coupling * (before.x + after.x - previousBase.x - nextBase.x) / 2;
      knot.y.goal = base.y + coupling * (before.y + after.y - previousBase.y - nextBase.y) / 2;
      const x = knot.x.step(dt) - base.x, y = knot.y.step(dt) - base.y;
      if (x * x + y * y < innerLimit) continue;
      const offset = Math.hypot(x, y);
      if (offset > slack) {
        knot.x.position = base.x + x * slack / offset;
        knot.y.position = base.y + y * slack / offset;
        knot.x.velocity *= 0.5;
        knot.y.velocity *= 0.5;
      }
    }
    for (let index = 1; index < segments; index++) {
      points[index].x = knots[index - 1].x.position;
      points[index].y = knots[index - 1].y.position;
    }

    let total = 0;
    for (let i = 0; i < segments; i++) {
      lengths[i] = distance(points[i], points[i + 1]);
      total += lengths[i];
    }
    let remaining = fraction < 1 ? total * fraction : Infinity;
    let path = "";
    let outgoing = this.#handle(0, out);
    for (let index = 0; index < segments && remaining > 0; index++) {
      const a = points[index], b = points[index + 1];
      const incoming = this.#handle(index + 1, into);
      const length = lengths[index];
      const visible = length > 0 ? Math.min(1, remaining / length) : 1;
      path += cubicCommand(a, { x: a.x + outgoing.x, y: a.y + outgoing.y },
        { x: b.x - incoming.x, y: b.y - incoming.y }, b, visible);
      outgoing = incoming;
      remaining -= length;
    }
    return path;
  }

  #handle(index: number, angle: number) {
    const points = this.#points, lengths = this.#lengths;
    if (index === 0 || index === segments) {
      const reach = lengths[index === 0 ? 0 : segments - 1] / 3;
      return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach };
    }
    const before = points[index - 1], after = points[index + 1];
    const x = after.x - before.x, y = after.y - before.y;
    const left = lengths[index - 1], right = lengths[index];
    const reach = 0.48 * Math.min(left, right);
    // The chord cannot exceed the sum of its two sides. Leave margin
    // for rounding, including the unit fallback for coincident ends.
    const gain = reach * (6 * 0.99) > Math.max(1, left + right)
      ? 1 / 6
      : Math.min(1 / 6, reach / (Math.hypot(x, y) || 1));
    return { x: x * gain, y: y * gain };
  }
}
