import { cssValues, fixed } from "./motion-format";

// The darkest ink in a mask has opacity 0.92. Cache thousandths.
const inkColor = /* @__PURE__ */ cssValues(3, 0, 921, ", rgb(0 0 0 / ", ") ");

// Adjacent frames usually share the same positions. Keep the exact
// coordinate in each slot. A collision only costs a fresh CSS string.
const positions: number[] = [];
const positionLabels: string[] = [];
function inkPosition(x: number) {
  const slot = (x * 10) & 511;
  if (positions[slot] !== x) {
    positions[slot] = x;
    positionLabels[slot] = fixed(x, 1) + "px";
  }
  return positionLabels[slot];
}

const prefix = "linear-gradient(90deg";

// Limit insertion work on long rows. Sort the indices without making a
// pair for every stop. Avoid flooding the small position cache here.
function longGradient(stops: number[]) {
  const order: number[] = [];
  for (let j = 0; j < stops.length; j += 2) order.push(j);
  order.sort((a, b) => stops[a] - stops[b]);
  let css = prefix;
  for (const j of order) css += inkColor(stops[j + 1]) + fixed(stops[j], 1) + "px";
  return css + ")";
}

/** Positions and opacities alternate. A rest on a narrow syllable can put
 *  a stop before its neighbor. Insert it after any stops at the same x. */
export function inkGradient(stops: number[]) {
  if (stops.length === 2) stops.push(stops[0] + 1, stops[1]);
  for (let i = 2; i < stops.length; i += 2) {
    const x = stops[i];
    if (x >= stops[i - 2]) continue;
    if (stops.length > 2 * 64) return longGradient(stops);
    const alpha = stops[i + 1];
    let j = i;
    do {
      stops[j] = stops[j - 2];
      stops[j + 1] = stops[j - 1];
      j -= 2;
    } while (j && x < stops[j - 2]);
    stops[j] = x;
    stops[j + 1] = alpha;
  }
  let css = prefix;
  for (let i = 0; i < stops.length; i += 2)
    css += inkColor(stops[i + 1]) + inkPosition(stops[i]);
  return css + ")";
}
