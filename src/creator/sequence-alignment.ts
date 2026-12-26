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
