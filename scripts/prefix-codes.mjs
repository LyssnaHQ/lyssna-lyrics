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

export function tree(counts, maxBits = 15) {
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

// The first pass uses fixed costs. Later passes estimate the bit cost
// from symbol frequencies and round to 1/256 bit for stable comparisons.
export function prices(counts, fallback, exact, maxBits) {
  const cost = new Float32Array(counts.length);
  const sum = counts.reduce((a, b) => a + b, 0);
  if (!sum) return cost.fill(fallback);
  // On the last pass, use the actual Huffman widths. Symbols the
  // previous plan didn't use still need an estimate so they can return.
  const widths = exact ? codeWidths(counts, maxBits) : undefined;
  for (let i = 0; i < cost.length; i++)
    cost[i] = widths?.[i] || Math.max(256, Math.round(256 * Math.log2(sum / (counts[i] || 0.5)))) / 256;
  return cost;
}
