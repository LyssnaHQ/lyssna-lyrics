// Bit-parallel longest common subsequence over reversed inputs. A set bit
// means including this left position increases the best suffix length by one.
// On a mismatch, skip the right entry only if skipping the left would lose a
// match. This preserves the earlier tie order for repeated words and lines.
export function suffixChoices(
  leftLength: number,
  right: string[],
  start: number,
  maskFor: (key: string) => bigint,
) {
  const rows = new Array<bigint>(right.length);
  let previous = 0n;
  for (let j = right.length - 1; j >= start; j--) {
    const mask = maskFor(right[j]);
    if (mask) {
      const choices = previous | mask;
      // Subtraction selects the first match that can advance each subsequence.
      const shifted = (previous << 1n) | 1n;
      previous = choices & ~(choices - shifted);
    }
    rows[j] = previous;
  }
  return (i: number, j: number) => !!(rows[j] & (1n << BigInt(leftLength - 1 - i)));
}

// Normalize each line once. Identical drafts and ordinary retiming passes
// need no suffix index. Only build it after the first differing line.
export function compareLines<T>(
  base: T[], head: T[], key: (line: T) => string,
  same: (before: T, after: T) => void,
  removed: (line: T) => void, added: (line: T) => void,
) {
  const left = base.map(key);
  const right = head.map(key);
  let i = 0, j = 0;
  while (i < left.length && j < right.length && left[i] === right[j]) same(base[i++], head[j++]);
  if (i < left.length && j < right.length) {
    const masks = new Map<string, bigint>();
    for (let row = i; row < left.length; row++) {
      const bit = 1n << BigInt(left.length - 1 - row);
      masks.set(left[row], (masks.get(left[row]) ?? 0n) | bit);
    }
    const skipHead = suffixChoices(left.length, right, j, text => masks.get(text) ?? 0n);
    while (i < left.length && j < right.length) {
      if (left[i] === right[j]) same(base[i++], head[j++]);
      else if (skipHead(i, j)) added(head[j++]);
      else removed(base[i++]);
    }
  }
  while (i < left.length) removed(base[i++]);
  while (j < right.length) added(head[j++]);
}
