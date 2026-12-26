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
