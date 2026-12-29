// After punctuation, an identifier byte or a dictionary prefix, different
// bytes are likely to follow. Group similar histograms so the reader needs
// one byte of context and a small number of Huffman tables.
export function groupContexts(counts, limit) {
  const rows = counts.map(row => row.slice());
  const totals = rows.map(row => row.reduce((a, b) => a + b));
  const size = totals.reduce((a, b) => a + b);
  const weights = new Float64Array(size + 1);
  for (let n = 1; n <= size; n++) weights[n] = Math.round(256 * n * Math.log2(n));

  // Estimated bits for one alphabet, or for two sharing the same codes.
  function bits(a, b) {
    const left = rows[a], right = rows[b];
    let cost = weights[totals[a] + (totals[b] ?? 0)];
    for (let i = 0; i < left.length; i++) cost -= weights[left[i] + (right?.[i] ?? 0)];
    return cost;
  }

  const label = Uint8Array.from(rows.keys());
  const active = new Set([...label].filter(i => totals[i]));
  const costs = rows.map((_, i) => bits(i));
  const losses = rows.map((_, i) => new Float64Array(i));
  function update(a, b) {
    losses[a][b] = bits(a, b) - costs[a] - costs[b];
  }
  for (const a of active) {
    for (const b of active) {
      if (a === b) break;
      update(a, b);
    }
  }

  // Merge the least costly pair. Only pairs touching the merged row
  // have changed. Insertion order makes equal costs deterministic.
  while (active.size > limit) {
    let keep, drop, best = Infinity;
    for (const a of active) {
      for (const b of active) {
        if (b === a) break;
        if (losses[a][b] >= best) continue;
        best = losses[a][b];
        keep = b;
        drop = a;
      }
    }
    active.delete(drop);
    for (let i = 0; i < label.length; i++) if (label[i] === drop) label[i] = keep;
    for (let i = 0; i < rows[keep].length; i++) rows[keep][i] += rows[drop][i];
    totals[keep] += totals[drop];
    costs[keep] = bits(keep);
    for (const i of active) {
      if (i !== keep) update(Math.max(i, keep), Math.min(i, keep));
    }
  }
  const ids = [...active];
  // An unseen byte can precede a token once the planner changes its matches.
  return label.map(i => Math.max(0, ids.indexOf(i)));
}
