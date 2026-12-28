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

// Build canonical prefix codes. A floor on rare symbol frequencies bounds
// the longest code. Never introduce an unused symbol unless the tree is empty.
export function codeWidths(counts, maxBits = 15) {
  let size = counts.length;
  while (size > 1 && !counts[size - 1]) size--;
  const widths = Array(size).fill(0);
  const symbols = widths.map((_, i) => i).filter(i => counts[i]);
  symbols.sort((a, b) => counts[a] - counts[b]);
  if (symbols.length < 2) widths[symbols[0] ?? 0] = 1;
  else {
    for (let floor = 1; ; floor *= 2) {
      const nodes = symbols.map(symbol => ({ symbol, weight: Math.max(counts[symbol], floor) }));
      const branches = [];
      let leaf = 0, branch = 0;
      const take = () => leaf < nodes.length && (branch === branches.length || nodes[leaf].weight <= branches[branch].weight)
        ? nodes[leaf++] : branches[branch++];
      while (branches.length < nodes.length - 1) {
        const left = take(), right = take();
        branches.push({ left, right, weight: left.weight + right.weight });
      }
      function setWidth(node, width) {
        if (node.left) {
          setWidth(node.left, width + 1);
          setWidth(node.right, width + 1);
        } else widths[node.symbol] = width;
      }
      setWidth(branches.at(-1), 0);
      if (Math.max(...widths) <= maxBits) break;
    }
  }

  return widths;
}

function tree(counts, maxBits = 15) {
  const widths = codeWidths(counts, maxBits);
  let next = 0;
  const codes = [];
  for (let width = 1; width <= maxBits; width++) {
    next <<= 1;
    for (let i = 0; i < widths.length; i++) {
      if (widths[i] !== width) continue;
      // The writer emits the least significant bit first, except for codes.
      let reverse = 0;
      for (let bit = 0; bit < width; bit++) reverse = (reverse << 1) | ((next >> bit) & 1);
      codes[i] = reverse;
      next++;
    }
  }
  return { widths, write: (put, symbol) => put(codes[symbol], widths[symbol]) };
}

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
