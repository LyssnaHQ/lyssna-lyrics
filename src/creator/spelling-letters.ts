// Three 4 KiB tables of possible letters for a gap between two fragments.
// Index by the low five bits of each neighbor, with zero padding at the
// boundaries. Collisions only admit extra candidates. Lookup still checks
// each surviving word with its original casing and flags.
export function letterIndex() {
  const after = new Int32Array(1024);
  const between = new Int32Array(1024);
  const before = new Int32Array(1024);
  function add(word: string) {
    let a = 0, b = 0;
    for (let i = 0; i < word.length + 2; i++) {
      const c = word.charCodeAt(i) & 31;
      after[(a << 5) | b] |= 1 << c;
      between[(a << 5) | c] |= 1 << b;
      before[(b << 5) | c] |= 1 << a;
      a = b;
      b = c;
    }
  }
  function allowed(word: string, start: number, end: number) {
    const a = word.charCodeAt(start - 2) & 31;
    const b = word.charCodeAt(start - 1) & 31;
    const c = word.charCodeAt(end) & 31;
    const d = word.charCodeAt(end + 1) & 31;
    return after[(a << 5) | b] & between[(b << 5) | c] & before[(c << 5) | d];
  }
  return { add, allowed };
}
