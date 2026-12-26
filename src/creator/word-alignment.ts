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

/** Word positions the two lists share, in order, as many as fit (longest common subsequence). */
export function alignWords(ours: string[], theirs: string[]) {
  const width = theirs.length + 1;
  const best = new Uint16Array((ours.length + 1) * width);
  for (let i = ours.length - 1; i >= 0; i--)
    for (let j = theirs.length - 1; j >= 0; j--)
      best[i * width + j] = sameWord(ours[i], theirs[j])
        ? best[(i + 1) * width + j + 1] + 1
        : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
  const pairs = new Map<number, number>();
  let i = 0;
  let j = 0;
  while (i < ours.length && j < theirs.length) {
    if (
      sameWord(ours[i], theirs[j]) &&
      best[i * width + j] === best[(i + 1) * width + j + 1] + 1
    )
      pairs.set(j++, i++);
    else if (best[(i + 1) * width + j] >= best[i * width + j + 1]) i++;
    else j++;
  }
  return pairs;
}
