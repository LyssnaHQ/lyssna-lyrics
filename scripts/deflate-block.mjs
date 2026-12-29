import { tree } from "./prefix-codes.mjs";

// Offline DEFLATE for embedded assets. The plugin still uses the browser's
// native gzip decoder. See RFC 1951 sections 3.2.5 and 3.2.7 for the tables.
const lengthBases = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const distanceBases = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function ranges(bases, limit) {
  const symbol = new Uint8Array(limit + 1);
  const bits = bases.map((_, i) => {
    const next = bases[i + 1] ?? limit + 1;
    symbol.fill(i, bases[i], next);
    return Math.ceil(Math.log2(next - bases[i]));
  });
  return { symbol, bits };
}
export const lengths = ranges(lengthBases, 258);
export const distances = ranges(distanceBases, 32768);

// Run-length encode the two trees, then encode those runs with a third tree.
function header(put, literals, offsets) {
  const widths = literals.widths.concat(offsets.widths);
  const histogram = new Uint32Array(19);
  const runs = [];
  function add(symbol, extra = 0, bits = 0) {
    histogram[symbol]++;
    runs.push({ symbol, extra, bits });
  }
  for (let i = 0; i < widths.length; ) {
    const width = widths[i++];
    let count = 1;
    while (widths[i] === width) { i++; count++; }
    if (width === 0) {
      while (count >= 11) {
        const n = Math.min(138, count);
        add(18, n - 11, 7);
        count -= n;
      }
      if (count >= 3) { add(17, count - 3, 3); count = 0; }
    } else {
      add(width);
      count--;
      while (count >= 3) {
        const n = Math.min(6, count);
        add(16, n - 3, 2);
        count -= n;
      }
    }
    for (let j = 0; j < count; j++) add(width);
  }
  const alphabet = tree(histogram, 7);
  let size = 19;
  while (size > 4 && !alphabet.widths[order[size - 1]]) size--;
  put(literals.widths.length - 257, 5);
  put(offsets.widths.length - 1, 5);
  put(size - 4, 4);
  for (let j = 0; j < size; j++) put(alphabet.widths[order[j]] ?? 0, 3);
  for (const { symbol, extra, bits } of runs) {
    alphabet.write(put, symbol);
    put(extra, bits);
  }
}

// Each section uses a dynamic block. Length zero is never emitted, and
// distance zero indicates that we need to write a literal byte instead.
export function writeBlock(put, input, start, last, { length, distance, literals, offsets }) {
  const lit = tree(literals);
  const off = tree(offsets);
  put(last ? 5 : 4, 3); // BFINAL, then BTYPE = 10.
  header(put, lit, off);
  for (let i = 0; i < length.length; i += length[i]) {
    if (!distance[i]) lit.write(put, input[start + i]);
    else {
      const l = lengths.symbol[length[i]];
      const d = distances.symbol[distance[i]];
      lit.write(put, 257 + l);
      put(length[i] - lengthBases[l], lengths.bits[l]);
      off.write(put, d);
      put(distance[i] - distanceBases[d], distances.bits[d]);
    }
  }
  lit.write(put, 256);
}
