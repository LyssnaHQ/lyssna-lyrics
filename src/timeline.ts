/** Index just past all entries at or before time, including ties. */
export function upperBound(entries: ArrayLike<number>, time: number) {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (entries[mid] <= time) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function preceding<Entry extends { start: number }>(entries: readonly Entry[], time: number): Entry | undefined {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (entries[middle].start <= time) low = middle + 1;
    else high = middle;
  }
  return entries[low - 1];
}

// Readers own dense arrays of lines and words. Already ordered rows
// need no sort. Fall back to the stable comparator for invalid clocks.
export function sortByStart<T extends { start_ms: number }>(rows: T[]) {
  let previous = -Infinity;
  for (let i = 0; i < rows.length; i++) {
    const time = rows[i].start_ms;
    if (!(time >= previous)) return rows.sort((a, b) => a.start_ms - b.start_ms);
    previous = time;
  }
  return rows;
}

// Lead and backing starts can cross a few earlier ends. Insert nearby
// boundaries in order, leaving large inversions for a full sort.
function orderBoundaries(times: number[]) {
  for (let i = 1; i < times.length; i++) {
    const time = times[i];
    if (time >= times[i - 1]) continue;
    if (i >= 12 && time < times[i - 12]) return false;
    let at = i;
    while (at && time < times[at - 1]) {
      times[at] = times[at - 1];
      at--;
    }
    times[at] = time;
  }
  return true;
}

// A numeric sort avoids JS comparisons on heavily interleaved songs.
// Preserve signed zero ties and the array type used by the frame loop.
export function sortBoundaries(times: number[], finite = times.every(Number.isFinite)) {
  if (finite && orderBoundaries(times)) return times;
  if (!finite || times.length < 64 || times.some(value => Object.is(value, -0))) return times.sort((a, b) => a - b);
  const sorted = new Float64Array(times).sort();
  for (let i = 0; i < sorted.length; i++) times[i] = sorted[i];
  return times;
}

/**
 * Index timed rows in start order. Stable ties keep the last lead in
 * document order. The largest end reached at each step lets a seek skip
 * complete passages without missing a long overlapping vocal.
 */
export function indexVocals(
  lines: readonly { background?: boolean }[],
  order: number[],
  startOf: (index: number) => number,
  endOf: (index: number) => number,
) {
  sortVocals(order, startOf);
  const starts = new Array<number>(order.length);
  const latestEnds = new Array<number>(order.length);
  const leads = new Array<number | undefined>(order.length);
  let lead: number | undefined;
  let lastEnd = -Infinity;
  for (let i = 0; i < order.length; i++) {
    const index = order[i];
    if (!lines[index].background) lead = index;
    lastEnd = Math.max(lastEnd, endOf(index));
    starts[i] = startOf(index);
    latestEnds[i] = lastEnd;
    leads[i] = lead;
  }
  return { starts, latestEnds, leads, lastEnd };
}

// Short backing vocals can cross a few neighbours. Move them in order,
// retaining ties. A distant jump is better handled by the native sort.
export function sortVocals(order: number[], startOf: (index: number) => number) {
  let first = 1;
  while (first < order.length && startOf(order[first]) >= startOf(order[first - 1])) first++;
  if (first >= order.length) return;
  // Invalid times make comparison order matter. Keep the entire input
  // intact until we know the timestamps are comparable.
  let earlier = -Infinity;
  for (let i = first - 1; i < order.length; i++) {
    if (i >= 12) earlier = Math.max(earlier, startOf(order[i - 12]));
    if (!(startOf(order[i]) >= earlier)) {
      order.sort((a, b) => startOf(a) - startOf(b));
      return;
    }
  }
  let last = startOf(order[first - 1]);
  for (let i = first; i < order.length; i++) {
    const index = order[i];
    const time = startOf(index);
    if (time >= last) {
      last = time;
      continue;
    }
    let at = i;
    do {
      order[at] = order[at - 1];
      at--;
    } while (at && time < startOf(order[at - 1]));
    order[at] = index;
  }
}
