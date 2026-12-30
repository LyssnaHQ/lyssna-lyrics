// After punctuation, an identifier byte or a dictionary prefix, different
// bytes are likely to follow. Group similar histograms so the reader needs
// one byte of context and a small number of Huffman tables.
export function groupContexts(counts, limit) {
  const rows = counts.map(row => row.slice());
  const totals = rows.map(row => row.reduce((a, b) => a + b));
  const size = totals.reduce((a, b) => a + b);
  const weights = new Float64Array(size + 1);
  for (let n = 1; n <= size; n++) weights[n] = Math.round(256 * n * Math.log2(n));

  // A symbol that appears in only one row cancels from the merge cost.
  // Intersect the masks to visit only symbols shared by both rows.
  const masks = rows.map(row => {
    const mask = new Uint32Array(Math.ceil(row.length / 32));
    for (let i = 0; i < row.length; i++) if (row[i]) mask[i >>> 5] |= 1 << (i & 31);
    return mask;
  });
  function combine(left, right) {
    return weights[left + right] - weights[left] - weights[right];
  }
  function loss(a, b) {
    const left = masks[a], right = masks[b];
    let cost = combine(totals[a], totals[b]);
    for (let j = 0; j < left.length; j++) {
      let both = left[j] & right[j];
      while (both) {
        const bit = 31 - Math.clz32(both);
        const i = j * 32 + bit;
        cost -= combine(rows[a][i], rows[b][i]);
        both ^= 1 << bit;
      }
    }
    return cost;
  }

  const label = Uint8Array.from(rows.keys());
  const active = [...label].filter(i => totals[i]);
  const losses = rows.map((_, i) => new Float64Array(i));
  for (let i = 1; i < active.length; i++) {
    const a = active[i];
    for (let j = 0; j < i; j++) losses[a][active[j]] = loss(a, active[j]);
  }

  // Merge the least costly pair. Row order breaks ties. Only the costs
  // touching the merged row need to be updated.
  while (active.length > limit) {
    let keep, index, best = Infinity;
    for (let i = 1; i < active.length; i++) {
      const row = losses[active[i]];
      for (let j = 0; j < i; j++) {
        const value = row[active[j]];
        if (value < best) {
          best = value;
          keep = active[j];
          index = i;
        }
      }
    }
    const [drop] = active.splice(index, 1);
    for (let i = 0; i < label.length; i++) if (label[i] === drop) label[i] = keep;
    for (let i = 0; i < rows[keep].length; i++) rows[keep][i] += rows[drop][i];
    totals[keep] += totals[drop];
    for (let i = 0; i < masks[keep].length; i++) masks[keep][i] |= masks[drop][i];
    for (const i of active) {
      if (i !== keep) losses[Math.max(i, keep)][Math.min(i, keep)] = loss(i, keep);
    }
  }

  refine(counts, { rows, totals, label, active, combine });

  // An unseen byte can precede a token once the planner changes its matches.
  return label.map(i => Math.max(0, active.indexOf(i)));
}

// A row merged early may fit another group better once the larger
// clusters have formed. Compare the cost of adding just this row.
function refine(counts, { rows, totals, label, active, combine }) {
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (let i = 0; i < counts.length; i++) {
      const source = counts[i], prev = label[i];
      const size = source.reduce((a, b) => a + b, 0);
      if (!size || size === totals[prev]) continue;
      const keys = [];
      for (let j = 0; j < source.length; j++) {
        if (!source[j]) continue;
        keys.push(j);
        rows[prev][j] -= source[j];
      }
      totals[prev] -= size;

      let best = Infinity, target = prev;
      for (const group of active) {
        let cost = combine(totals[group], size);
        const row = rows[group];
        for (const j of keys) cost -= combine(row[j], source[j]);
        if (cost < best || (cost === best && group === prev)) {
          best = cost;
          target = group;
        }
      }

      for (const j of keys) rows[target][j] += source[j];
      totals[target] += size;
      label[i] = target;
      if (target !== prev) changed = true;
    }
    if (!changed) break;
  }
}
