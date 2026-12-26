/** Stable playlist order. Keep original positions to resolve ties after
 * recording progress changes, without retaining a wrapper for each row. */
export function playlistOrder<T>(items: T[], score: (item: T, index: number) => number) {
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
      const order = score(sorted[i], index);
      if (order < previous || (i && order === previous && index < indices[i - 1])) return true;
      previous = order;
    }
    return false;
  }
  return { sorted, moved };
}

function rankedPositions<T>(items: T[], score: (item: T, index: number) => number) {
  // Reserve the low bits for the source position. An integer score (including
  // a negative descending score) and its tie break fit in 53 bits for normal
  // Spotify playlists. Native numeric sort then needs no JS comparisons.
  const stride = 2 ** Math.ceil(Math.log2(items.length || 1));
  const mask = stride - 1;
  function byComparison() {
    return items.map((item, index) => ({ index, order: score(item, index) }))
      .sort((a, b) => a.order - b.order || a.index - b.index)
      .map(row => row.index);
  }
  if (stride > 2 ** 31) return byComparison();
  const positions = new Float64Array(items.length);
  let ordered = true;
  for (let i = 0; i < items.length; i++) {
    if (!(i in items)) return byComparison();
    const order = score(items[i], i);
    const value = order * stride + i;
    if (!Number.isInteger(order) || !Number.isSafeInteger(value)) return byComparison();
    if (i && value < positions[i - 1]) ordered = false;
    positions[i] = value;
  }
  if (!ordered) positions.sort();
  for (let i = 0; i < positions.length; i++) positions[i] &= mask;
  return positions;
}

export function orderKey(seed: number, item: { uid?: string; uri?: string } | null | undefined, index: number) {
  let hash = 2166136261 ^ seed;
  const id = item?.uid || (item?.uri ?? "") + ":" + index;
  for (let i = 0; i < id.length; i++) {
    const unit = id.charCodeAt(i);
    hash = Math.imul(hash ^ unit, 16777619);
    // Preserve the original string iterator's treatment of surrogate pairs.
    if (unit >= 0xd800 && unit <= 0xdbff && id.codePointAt(i)! > 0xffff) i++;
  }
  return hash >>> 0;
}
