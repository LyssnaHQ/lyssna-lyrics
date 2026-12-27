type Score<T> = (item: T, index: number) => number | undefined;

/** Stable numeric order, with missing scores last. Keep original positions to resolve ties after
 * recording progress changes, without retaining a wrapper for each row. */
export function rankedOrder<T>(items: T[], score: Score<T>, compact = false) {
  const stride = 2 ** Math.ceil(Math.log2(items.length || 1));
  const keys = rankedKeys(items, score, stride, compact);
  // Both packed keys and fallback indices carry the original position
  // in their low bits. Decode as we read instead of rewriting the buffer.
  const mask = stride - 1;
  const sorted = new Array<T>(items.length);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === undefined) break; // Sparse input leaves holes at the end.
    sorted[i] = items[(key & mask) >>> 0];
  }
  function moved() {
    let previous = -Infinity;
    let previousIndex = -1;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key === undefined) break;
      const index = (key & mask) >>> 0;
      const order = score(sorted[i], index) ?? Infinity;
      if (order < previous || (order === previous && index < previousIndex)) return true;
      previous = order;
      previousIndex = index;
    }
    return false;
  }
  return { sorted, moved };
}

function rankedKeys<T>(items: T[], score: Score<T>, stride: number, compact: boolean) {
  // Pack a signed score above the original position. Recording percentages
  // fit in 32 bits with the position, shuffle hashes need the wider range.
  // The highest block is reserved for missing scores.
  const bound = compact ? 2 ** 31 : 2 ** 53;
  const missing = bound - stride;
  function byComparison() {
    return items.map((item, index) => ({ index, order: score(item, index) }))
      .sort((a, b) => {
        if (a.order === undefined || b.order === undefined) return Number(a.order === undefined) - Number(b.order === undefined);
        return a.order - b.order || a.index - b.index;
      })
      .map(row => row.index);
  }
  if (stride > 2 ** 31) return byComparison();
  const positions = compact ? new Int32Array(items.length) : new Float64Array(items.length);
  let ordered = true;
  let previous = -Infinity;
  // Store differences so millisecond timestamps leave room for tie breaks.
  let origin: number | undefined;
  for (let i = 0; i < items.length; i++) {
    if (!(i in items)) return byComparison();
    const order = score(items[i], i);
    const value = order === undefined ? missing + i : (order - (origin ??= order)) * stride + i;
    if (order !== undefined && (!Number.isSafeInteger(order) || value <= -bound || value >= missing)) return byComparison();
    if (value < previous) ordered = false;
    positions[i] = value;
    previous = value;
  }
  if (!ordered) positions.sort();
  return positions;
}
