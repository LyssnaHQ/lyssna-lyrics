// Find the lowest edit distance from a reading to any substring of a
// candidate. Myers' bit-vector algorithm updates 32 rows per operation.
// The first row stays zero, so any prefix of the candidate can be skipped.
function readingDistance(pattern: string[]) {
  const blocks = Math.ceil(pattern.length / 32);
  const finalBit = 1 << ((pattern.length - 1) & 31);
  const masks = new Map<string, Int32Array>();
  for (let i = 0; i < pattern.length; i++) {
    let bits = masks.get(pattern[i]);
    if (!bits) masks.set(pattern[i], bits = new Int32Array(blocks));
    bits[i >>> 5] |= 1 << (i & 31);
  }
  const positive = new Int32Array(blocks);
  const negative = new Int32Array(blocks);

  function distance(letters: string[], trace?: Int32Array) {
    positive.fill(-1);
    negative.fill(0);
    let score = pattern.length;
    let lowest = score;
    let end = 0;
    for (let column = 0; column < letters.length; column++) {
      const matches = masks.get(letters[column]);
      let carry = 0;
      for (let block = 0; block < blocks; block++) {
        const up = positive[block];
        const down = negative[block];
        const equal = matches?.[block] ?? 0;
        const vertical = equal | down;
        const bits = equal | Number(carry < 0);
        const horizontal = (((bits & up) + up) ^ up) | bits;
        const plus = down | ~(horizontal | up);
        const minus = up & horizontal;
        const right = (plus << 1) | Number(carry > 0);
        const left = (minus << 1) | Number(carry < 0);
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
        const last = block === blocks - 1 ? finalBit : 1 << 31;
        carry = Number(!!(plus & last)) - Number(!!(minus & last));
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

  // Keep only two direction bits per cell, and only for the winner.
  // Walk diagonally before up before left to preserve tied boundaries.
  function positions(letters: string[]) {
    const trace = new Int32Array(letters.length * blocks * 2);
    let column = distance(letters, trace);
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
  return { distance, positions };
}

// Keep the first candidate on ties. Reconstruct word boundaries once,
// using the original diagonal-first choice for equally good alignments.
export function closestReading<T extends { letters: string[] }>(ours: string[], candidates: T[]) {
  let best: T | undefined;
  let limit = Math.floor(ours.length * 0.3) + 1;
  const { distance, positions } = readingDistance(ours);
  for (const candidate of candidates) {
    if (ours.length - candidate.letters.length >= limit) continue;
    const cost = distance(candidate.letters);
    if (cost >= limit) continue;
    best = candidate;
    limit = cost;
    if (!cost) break;
  }
  if (best) return { theirs: best, at: positions(best.letters) };
}
