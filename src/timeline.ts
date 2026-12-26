/** Index just past all entries at or before time, including ties. */
export function upperBound(entries: readonly number[], time: number) {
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
  order.sort((a, b) => startOf(a) - startOf(b));
  const starts: number[] = [];
  const latestEnds: number[] = [];
  const leads: (number | undefined)[] = [];
  let lead: number | undefined;
  let lastEnd = -Infinity;
  for (const index of order) {
    if (!lines[index].background) lead = index;
    lastEnd = Math.max(lastEnd, endOf(index));
    starts.push(startOf(index));
    latestEnds.push(lastEnd);
    leads.push(lead);
  }
  return { starts, latestEnds, leads, lastEnd };
}
