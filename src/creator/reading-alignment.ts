// Find the lowest edit distance from a reading to any substring of a
// candidate. Myers' bit-vector algorithm updates 32 rows per operation.
// The first row stays zero, so any prefix of the candidate can be skipped.
function readingDistance(pattern: number[]) {
  const blocks = Math.ceil(pattern.length / 32);
  const finalShift = (pattern.length - 1) & 31;
  const masks: Int32Array[] = [];
  for (let i = 0; i < pattern.length; i++) {
    const bits = masks[pattern[i]] ??= new Int32Array(blocks);
    bits[i >>> 5] |= 1 << (i & 31);
  }
  const absent = new Int32Array(blocks);
  const positive = new Int32Array(blocks);
  const negative = new Int32Array(blocks);

  function distance(letters: number[], limit = pattern.length, trace?: Int32Array) {
    positive.fill(-1);
    negative.fill(0);
    let score = pattern.length;
    let lowest = limit;
    let end = 0;
    for (let column = 0; column < letters.length; column++) {
      // Each remaining letter can reduce the distance by at most one.
      if (score - lowest >= letters.length - column) break;
      const matches = masks[letters[column]] ?? absent;
      let carry = 0;
      for (let block = 0; block < blocks; block++) {
        const up = positive[block];
        const down = negative[block];
        const equal = matches[block];
        const vertical = equal | down;
        const bits = equal | (carry >>> 31);
        const horizontal = (((bits & up) + up) ^ up) | bits;
        const plus = down | ~(horizontal | up);
        const minus = up & horizontal;
        const right = (plus << 1) | Number(carry > 0);
        const left = (minus << 1) | (carry >>> 31);
        positive[block] = left | ~(vertical | right);
        negative[block] = right & vertical;
        if (trace) {
          // The change from the diagonal is the old vertical delta
          // plus the new horizontal delta. Prefer the diagonal on a
          // match or a total of one (one positive and one zero).
          const at = (column * blocks + block) * 2;
          trace[at] = equal | (plus & ~(up | down)) | (up & ~(plus | minus));
          trace[at + 1] = positive[block];
        }
        // The change in the last row becomes the next block's first row.
        const shift = block === blocks - 1 ? finalShift : 31;
        carry = ((plus >>> shift) & 1) - ((minus >>> shift) & 1);
      }
      score += carry;
      if (score < lowest) {
        lowest = score;
        end = column + 1;
      }
      if (!lowest) break;
    }
    return trace ? end : lowest;
  }

  // For short patterns the entire column fits in two registers. Only the
  // winning candidate goes back through the full trace calculation.
  function shortDistance(letters: number[], limit = pattern.length) {
    let up = -1, down = 0;
    let score = pattern.length;
    for (let i = 0; i < letters.length && score - limit < letters.length - i; i++) {
      const equal = masks[letters[i]]?.[0] ?? 0;
      const vertical = equal | down;
      const horizontal = (((equal & up) + up) ^ up) | equal;
      const plus = down | ~(horizontal | up);
      const minus = up & horizontal;
      up = (minus << 1) | ~(vertical | (plus << 1));
      down = (plus << 1) & vertical;
      score += ((plus >>> finalShift) & 1) - ((minus >>> finalShift) & 1);
      if (score < limit) limit = score;
      if (!limit) break;
    }
    return limit;
  }

  // Keep only two direction bits per cell, and only for the winner.
  // Walk diagonally before up before left to preserve tied boundaries.
  function positions(letters: number[]) {
    const trace = new Int32Array(letters.length * blocks * 2);
    let column = distance(letters, pattern.length, trace);
    const at = new Array<number>(pattern.length + 1);
    let row = pattern.length;
    at[row] = column;
    while (row > 0) {
      if (column) {
        const block = ((column - 1) * blocks + ((row - 1) >>> 5)) * 2;
        const bit = 1 << ((row - 1) & 31);
        if (trace[block] & bit) column--;
        else if (!(trace[block + 1] & bit)) {
          column--;
          continue;
        }
      }
      at[--row] = column;
    }
    return at;
  }
  return { distance: blocks === 1 ? shortDistance : distance, positions };
}

// Keep the first candidate on ties. Reconstruct word boundaries once,
// using the original diagonal-first choice for equally good alignments.
export function closestReading<T extends { letters: number[] }>(ours: number[], candidates: T[]) {
  let best: T | undefined;
  let limit = Math.floor(ours.length * 0.3) + 1;
  const { distance, positions } = readingDistance(ours);
  for (const candidate of candidates) {
    if (ours.length - candidate.letters.length >= limit) continue;
    const cost = distance(candidate.letters, limit);
    if (cost >= limit) continue;
    best = candidate;
    limit = cost;
    if (!cost) break;
  }
  if (best) return { theirs: best, at: positions(best.letters) };
}
