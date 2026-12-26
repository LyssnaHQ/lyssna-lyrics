// Genius spellings can differ by one insertion, deletion or substitution.
// Compare UTF-16 code units just as the draft's edit distance did.
export function sameWord(a: string, b: string) {
  if (a === b) return true;
  const length = Math.min(a.length, b.length);
  if (length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < length && a[i] === b[i]) i++;
  const skipA = a.length >= b.length ? 1 : 0;
  const skipB = b.length >= a.length ? 1 : 0;
  for (; i + skipA < a.length && i + skipB < b.length; i++) {
    if (a[i + skipA] !== b[i + skipB]) return false;
  }
  return true;
}

// One edit leaves either the first or last two code units untouched for
// words of length four or more. Shorter words only match exactly.
function matchMasks(ours: string[], first: number) {
  const beginnings = new Map<string, number[]>();
  const endings = new Map<string, number[]>();
  function add(index: Map<string, number[]>, key: string, bit: number) {
    const group = index.get(key);
    if (group) group.push(bit);
    else index.set(key, [bit]);
  }
  for (let i = first; i < ours.length; i++) {
    const word = ours[i];
    const bit = ours.length - 1 - i;
    add(beginnings, word.slice(0, 2), bit);
    if (word.length >= 4) add(endings, word.slice(-2), bit);
  }

  const masks = new Map<string, bigint>();
  return (word: string) => {
    const saved = masks.get(word);
    if (saved !== undefined) return saved;
    let mask = 0n;
    function mark(bits?: number[]) {
      if (!bits) return;
      for (const bit of bits) {
        if (sameWord(ours[ours.length - 1 - bit], word)) mask |= 1n << BigInt(bit);
      }
    }
    mark(beginnings.get(word.slice(0, 2)));
    if (word.length >= 4) mark(endings.get(word.slice(-2)));
    masks.set(word, mask);
    return mask;
  };
}

/** Longest common subsequence. Map source positions to draft positions. */
export function alignWords(ours: string[], theirs: string[]) {
  const pairs = new Map<number, number>();
  let i = 0, j = 0;
  while (i < ours.length && j < theirs.length && sameWord(ours[i], theirs[j])) pairs.set(j++, i++);
  if (i === ours.length || j === theirs.length) return pairs;

  // Bit-parallel LCS over reversed words. A set bit means including this draft
  // position increases the best suffix length by one. Subtracting the shifted
  // previous row selects the first match that can advance each subsequence.
  const matches = matchMasks(ours, i);
  const rows = new Array<bigint>(theirs.length);
  let previous = 0n;
  for (let source = theirs.length - 1; source >= j; source--) {
    const mask = matches(theirs[source]);
    if (mask) {
      const choices = previous | mask;
      const shifted = (previous << 1n) | 1n;
      previous = choices & ~(choices - shifted);
    }
    rows[source] = previous;
  }

  // Prefer a match, then skip a draft word on ties. This order selects the
  // same occurrences when lyrics contain repeated lines.
  while (i < ours.length && j < theirs.length) {
    if (sameWord(ours[i], theirs[j])) pairs.set(j++, i++);
    else {
      const bit = 1n << BigInt(ours.length - 1 - i);
      if (rows[j] & bit) j++;
      else i++;
    }
  }
  return pairs;
}
