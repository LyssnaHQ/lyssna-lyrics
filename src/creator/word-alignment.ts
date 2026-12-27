import { suffixChoices } from "./sequence-alignment";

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

/** Longest common subsequence. Draft position for each source word, or -1. */
export function alignWords(ours: string[], theirs: string[]) {
  const pairs = new Int32Array(theirs.length).fill(-1);
  let i = 0, j = 0;
  while (i < ours.length && j < theirs.length && sameWord(ours[i], theirs[j])) pairs[j++] = i++;
  if (i === ours.length || j === theirs.length) return pairs;

  const skipSource = suffixChoices(ours.length, theirs, j, matchMasks(ours, i));

  // Prefer a match, then skip a draft word on ties. This order selects the
  // same occurrences when lyrics contain repeated lines.
  while (i < ours.length && j < theirs.length) {
    if (sameWord(ours[i], theirs[j])) pairs[j++] = i++;
    else if (skipSource(i, j)) j++;
    else i++;
  }
  return pairs;
}
