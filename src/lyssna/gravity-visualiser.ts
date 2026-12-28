import type { GravityBody } from "../gravity-frame";
import type { Rect } from "./gravity-body";
import type { VisualiserFrame } from "./visualiser-frame";

/** Collide each rotated word with the bars as rounded on the canvas. */
export function collideWithVisualiser(bodies: readonly GravityBody[], renderFrame: number, frame: VisualiserFrame, area: Rect) {
  if (!frame.peak) return;
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const pixels = frame.canvas.width;
  if (width <= 0 || height <= 0 || pixels <= 0) return;
  const slot = width / frame.heights.length;
  const pixelScale = width / pixels;
  const ceiling = Math.max(area.top, area.bottom - frame.peak * height);
  for (const body of bodies) {
    // The bounding circle encloses the word at every angle.
    if (body.entryFrame === renderFrame || body.y + body.radius <= ceiling) continue;
    const angle = body.angle * Math.PI / 180;
    const cosine = Math.cos(angle), sine = Math.sin(angle);
    const halfWidth = body.width * body.scale / 2, halfHeight = body.height * body.scale / 2;
    const widthX = halfWidth * cosine, widthY = halfWidth * sine;
    const heightX = -halfHeight * sine, heightY = halfHeight * cosine;
    const extentY = Math.abs(widthY) + Math.abs(heightY);
    const bottom = body.y + extentY;
    if (bottom <= ceiling || body.y - extentY >= area.bottom) continue;

    const extentX = Math.abs(widthX) + Math.abs(heightX);
    const first = Math.max(0, Math.floor((body.x - extentX - area.left) / slot));
    const last = Math.min(frame.heights.length - 1, Math.floor((body.x + extentX - area.left) / slot));
    if (first > last) continue;
    let overlap = 0;
    let contactX = 0;
    let contacts = 0;
    let contactSpeed = 0;
    for (let index = first; index <= last; index++) {
      if (frame.heights[index] <= 0) continue;
      const top = area.bottom - frame.heights[index] * height;
      if (top >= bottom) continue;
      const left = area.left + frame.left[index] * pixelScale;
      const right = left + frame.barWidth * pixelScale;
      let foot = -Infinity;
      let footX = Math.max(left, Math.min(right, body.x));
      if (sine === 0) {
        if (body.x + extentX < left || body.x - extentX > right) continue;
        foot = bottom;
      } else {
        // Walk the rotated corners clockwise, starting at the top left.
        // A contact can be a corner or an edge crossing a side of the bar.
        let ax = body.x - widthX - heightX, ay = body.y - widthY - heightY;
        for (let corner = 0; corner < 4; corner++) {
          const lower = corner === 1 || corner === 2;
          const bx = body.x + (corner < 2 ? widthX : -widthX) + (lower ? heightX : -heightX);
          const by = body.y + (corner < 2 ? widthY : -widthY) + (lower ? heightY : -heightY);
          if (ax >= left && ax <= right && ay > foot) {
            foot = ay;
            footX = ax;
          }
          for (let side = 0; side < 2; side++) {
            const edge = side ? right : left;
            // Only endpoints on opposite sides of the bar edge cross it.
            const fromA = edge - ax;
            if (fromA * (edge - bx) >= 0) continue;
            const y = ay + (by - ay) * fromA / (bx - ax);
            if (y > foot) {
              foot = y;
              footX = edge;
            }
          }
          ax = bx;
          ay = by;
        }
      }
      const penetration = foot - top;
      if (penetration <= 0) continue;
      if (penetration > overlap + 0.5 || contacts === 0) {
        overlap = penetration;
        contactX = footX;
        contacts = 1;
        contactSpeed = frame.rise[index] * height;
      } else if (penetration >= overlap - 0.5) {
        overlap = Math.max(overlap, penetration);
        contactX += footX;
        contacts++;
        contactSpeed = Math.max(contactSpeed, frame.rise[index] * height);
      }
    }
    if (overlap <= 0) continue;
    const offset = Math.max(-1, Math.min(1, (body.x - contactX / contacts) / Math.max(extentX, slot)));
    const approach = Math.max(0, body.vy + contactSpeed);
    const launch = Math.min(360, 62 + approach * 0.52 + overlap * 0.5);
    body.y -= overlap + 0.5;
    body.vy = Math.min(body.vy, -launch);
    body.vx += offset * launch * 0.38;
    body.spin = Math.max(-138, Math.min(138, body.spin + offset * launch * 0.45));
  }
}
