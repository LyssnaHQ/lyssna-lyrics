import { clamp01 } from "../unit-interval";
import type { Body, Rect } from "./space-gravity";
import { spectrumAmplitude, spectrumLevel } from "../creator/spectrum-analysis.js";

export const VISUALISER_BARS = 48;
export const VISUALISER_BAR_FILL = 0.62;

// Live FFT amplitudes and saved 16-bit levels share the same display
// scale. Since the encoding is monotonic, only quantize the winning bin.
const decibels = new Float64Array(VISUALISER_BARS);
export function spectrumBars(bars: Uint8Array, levels: Uint16Array | Float32Array,
  columns = 1, column = 0, amplitude = false) {
  const live = levels instanceof Float32Array;
  const scaled = live || amplitude;
  const rows = levels.length / columns;
  const db = bars.length <= decibels.length ? decibels : new Float64Array(bars.length);
  let max = -Infinity;
  let last = rows;
  for (let bar = 0; bar < bars.length; bar++) {
    const first = rows - Math.floor((bar + 1) * rows / bars.length);
    let peak = 0;
    if (live) {
      for (let row = first; row < last; row++) {
        if (levels[row] > peak) peak = levels[row];
      }
      if (peak > 0) peak = spectrumLevel(peak);
    } else {
      for (let row = first; row < last; row++) peak = Math.max(peak, levels[row * columns + column]);
    }
    last = first;
    if (scaled) {
      db[bar] = peak === 0 ? -Infinity : 20 * Math.log10(spectrumAmplitude(peak));
      max = Math.max(max, db[bar]);
    } else {
      bars[bar] = Math.round(Math.min(1, peak / 5400) * 255);
    }
  }
  if (scaled) {
    const floor = Math.max(-120, max - 70);
    for (let bar = 0; bar < bars.length; bar++) {
      bars[bar] = Math.round(clamp01((db[bar] - floor) / 70) * 255);
    }
  }
  return bars;
}

export type VisualiserFrame = {
  canvas: HTMLCanvasElement;
  heights: Float32Array;
  rise: Float32Array;
};

/** Collide the word's rotated box with the painted part of each nearby bar. */
export function collideWithVisualiser(body: Body, frame: VisualiserFrame, area: Rect) {
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  if (width <= 0 || height <= 0 || frame.canvas.width <= 0) return;
  const angle = body.angle * Math.PI / 180;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  const halfWidth = body.width * body.scale / 2, halfHeight = body.height * body.scale / 2;
  const widthX = halfWidth * cosine, widthY = halfWidth * sine;
  const heightX = -halfHeight * sine, heightY = halfHeight * cosine;
  const extentY = Math.abs(widthY) + Math.abs(heightY);
  const bottom = body.y + extentY;
  if (bottom <= area.top || body.y - extentY >= area.bottom) return;

  const extentX = Math.abs(widthX) + Math.abs(heightX);
  const slot = width / frame.heights.length;
  const first = Math.max(0, Math.floor((body.x - extentX - area.left) / slot));
  const last = Math.min(frame.heights.length - 1, Math.floor((body.x + extentX - area.left) / slot));
  const canvasSlot = frame.canvas.width / frame.heights.length;
  const canvasBar = Math.max(1, canvasSlot * VISUALISER_BAR_FILL);
  const pixelScale = width / frame.canvas.width;
  if (first > last) return;
  let overlap = 0;
  let contactX = 0;
  let contacts = 0;
  let contactSpeed = 0;
  for (let index = first; index <= last; index++) {
    if (frame.heights[index] <= 0) continue;
    const top = area.bottom - frame.heights[index] * height;
    if (top >= bottom) continue;
    const left = area.left + Math.round(index * canvasSlot + (canvasSlot - canvasBar) / 2) * pixelScale;
    const right = left + Math.round(canvasBar) * pixelScale;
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
        const min = Math.min(ax, bx), max = Math.max(ax, bx);
        for (let side = 0; side < 2; side++) {
          const edge = side ? right : left;
          if (edge <= min || edge >= max) continue;
          const y = ay + (by - ay) * (edge - ax) / (bx - ax);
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
  if (overlap <= 0) return;
  const offset = Math.max(-1, Math.min(1, (body.x - contactX / contacts) / Math.max(extentX, slot)));
  const approach = Math.max(0, body.vy + contactSpeed);
  const launch = Math.min(360, 62 + approach * 0.52 + overlap * 0.5);
  body.y -= overlap + 0.5;
  body.vy = Math.min(body.vy, -launch);
  body.vx += offset * launch * 0.38;
  body.spin = Math.max(-138, Math.min(138, body.spin + offset * launch * 0.45));
}
