import { lengths, distances, writeBlock } from "./deflate-block.mjs";

// Store only the nearest occurrence for each match length. Hash chains
// use four bytes. A separate lookup catches the nearest three-byte match.
function matchTable(input) {
  const short = new Int32Array(65536).fill(-1);
  const heads = new Int32Array(65536).fill(-1);
  const previous = new Int32Array(32768);
  const start = new Uint32Array(input.length + 1);
  // Each pair packs the length above a 16-bit distance. The last slot in
  // start gives the end of the final range of pairs.
  let matches = new Uint32Array(input.length * 3);
  let count = 0;
  function add(size, back) {
    if (count === matches.length) {
      const grown = new Uint32Array(count * 2);
      grown.set(matches);
      matches = grown;
    }
    matches[count++] = size << 16 | back;
  }
  for (let i = 0; i < input.length; i++) {
    start[i] = count;
    if (i + 2 >= input.length) continue;
    const key = input[i] | input[i + 1] << 8 | input[i + 2] << 16;
    const hash = Math.imul(key, 0x9e3779b1) >>> 16;
    const first = Math.max(0, i - 32768);
    const near = short[hash];
    short[hash] = i;
    if (near >= first && input[i] === input[near] && input[i + 1] === input[near + 1] && input[i + 2] === input[near + 2])
      add(3, i - near);
    const long = Math.imul(key ^ input[i + 3] << 24, 0x9e3779b1) >>> 16;
    const max = Math.min(258, input.length - i);
    let tried = 3, left = 96;
    for (let j = heads[long]; tried < max && j >= first && left-- > 0; j = previous[j & 32767]) {
      if (input[j + tried] !== input[i + tried] || input[i] !== input[j] || input[i + 1] !== input[j + 1]) continue;
      let n = 2;
      while (n < max && input[i + n] === input[j + n]) n++;
      if (n <= tried) continue;
      add(n, i - j);
      tried = n;
    }
    previous[i & 32767] = heads[long];
    heads[long] = i;
  }
  start[input.length] = count;
  return { start, matches };
}

// The first pass uses fixed costs. On the second, estimate the bit cost
// from symbol frequencies and round to 1/256 bit for stable comparisons.
function prices(counts, fallback) {
  const cost = new Float32Array(counts.length);
  const sum = counts.reduce((a, b) => a + b, 0);
  if (!sum) return cost.fill(fallback);
  for (let i = 0; i < cost.length; i++)
    cost[i] = Math.max(256, Math.round(256 * Math.log2(sum / (counts[i] || 0.5)))) / 256;
  return cost;
}

function planBlock(input, table, start, end) {
  const best = new Float64Array(end - start + 1);
  const length = new Uint16Array(end - start);
  const distance = new Uint16Array(end - start);
  const literals = new Uint32Array(286);
  const offsets = new Uint32Array(30);
  for (let round = 0; round < 2; round++) {
    const litCost = prices(literals, 8);
    const offsetCost = prices(offsets, 5);
    const matchCost = new Float32Array(259);
    for (let n = 3; n <= 258; n++) {
      const code = lengths.symbol[n];
      matchCost[n] = litCost[257 + code] + lengths.bits[code];
    }
    // Price each suffix from right to left. A longer local match can be
    // more expensive than a literal followed by a better match one byte on.
    for (let i = end - 1; i >= start; i--) {
      const at = i - start;
      let cost = litCost[input[i]] + best[at + 1];
      let size = 1, back = 0, tried = 2;
      for (let k = table.start[i]; k < table.start[i + 1]; k++) {
        const pair = table.matches[k];
        const n = Math.min(pair >>> 16, end - i);
        const gap = pair & 65535;
        const code = distances.symbol[gap];
        const price = offsetCost[code] + distances.bits[code];
        while (tried < n) {
          tried++;
          const candidate = price + matchCost[tried] + best[at + tried];
          if (candidate < cost) { cost = candidate; size = tried; back = gap; }
        }
      }
      best[at] = cost;
      length[at] = size;
      distance[at] = back;
    }
    literals.fill(0);
    offsets.fill(0);
    literals[256] = 1;
    for (let i = 0; i < length.length; i += length[i]) {
      if (!distance[i]) literals[input[start + i]]++;
      else {
        literals[257 + lengths.symbol[length[i]]]++;
        offsets[distances.symbol[distance[i]]]++;
      }
    }
  }
  return { length, distance, literals, offsets };
}

// Reuse the native gzip header, checksum and size. Keep the
// original stream if the new block headers or matches cost more.
export function repack(input, chunks, original) {
  if (!input.length || original[3] !== 0) return original;
  const table = matchTable(input);
  const bytes = [];
  let acc = 0, fill = 0;
  function put(value, width) {
    acc |= value << fill;
    fill += width;
    while (fill >= 8) {
      bytes.push(acc & 255);
      acc >>>= 8;
      fill -= 8;
    }
  }
  let start = 0;
  for (const chunk of chunks) {
    if (!chunk.length) continue;
    const end = start + chunk.length;
    writeBlock(put, input, start, end === input.length, planBlock(input, table, start, end));
    if (bytes.length + 18 >= original.length) return original;
    start = end;
  }
  if (fill) bytes.push(acc);
  return Buffer.concat([original.subarray(0, 10), Buffer.from(bytes), original.subarray(-8)]);
}
