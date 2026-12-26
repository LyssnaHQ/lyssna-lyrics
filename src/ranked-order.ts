type Score<T> = (item: T, index: number) => number | undefined;

/** Stable numeric order, with missing scores last. Keep original positions to resolve ties after
 * recording progress changes, without retaining a wrapper for each row. */
export function rankedOrder<T>(items: T[], score: Score<T>) {
  const indices = rankedPositions(items, score);
  const sorted = new Array<T>(items.length);
  for (let i = 0; i < indices.length; i++) {
    const index = indices[i];
    if (index === undefined) break; // Sparse input leaves holes at the end.
    sorted[i] = items[index];
  }
  function moved() {
    let previous = -Infinity;
    for (let i = 0; i < indices.length; i++) {
      const index = indices[i];
      if (index === undefined) break;
      const order = score(sorted[i], index) ?? Infinity;
      if (order < previous || (i && order === previous && index < indices[i - 1])) return true;
      previous = order;
    }
    return false;
  }
  return { sorted, moved };
}

function rankedPositions<T>(items: T[], score: Score<T>) {
  // Reserve the low bits for the source position. An integer score (including
  // a negative descending score) and its tie break fit in 53 bits for normal
  // Spotify playlists. Native numeric sort then needs no JS comparisons.
  const stride = 2 ** Math.ceil(Math.log2(items.length || 1));
  const mask = stride - 1;
  // Reserve the highest block of safe integers for missing values.
  const missing = 2 ** 53 - stride;
  function byComparison() {
    return items.map((item, index) => ({ index, order: score(item, index) }))
      .sort((a, b) => {
        if (a.order === undefined || b.order === undefined) return Number(a.order === undefined) - Number(b.order === undefined);
        return a.order - b.order || a.index - b.index;
      })
      .map(row => row.index);
  }
  if (stride > 2 ** 31) return byComparison();
  const positions = new Float64Array(items.length);
  let ordered = true;
  for (let i = 0; i < items.length; i++) {
    if (!(i in items)) return byComparison();
    const order = score(items[i], i);
    const value = order === undefined ? missing + i : order * stride + i;
    if (order !== undefined && (!Number.isInteger(order) || !Number.isSafeInteger(value) || value >= missing)) return byComparison();
    if (i && value < positions[i - 1]) ordered = false;
    positions[i] = value;
  }
  if (!ordered) positions.sort();
  for (let i = 0; i < positions.length; i++) positions[i] &= mask;
  return positions;
}
