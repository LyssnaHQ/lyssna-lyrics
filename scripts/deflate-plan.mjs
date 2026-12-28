import { codeWidths, lengths, distances, writeBlock } from "./deflate-block.mjs";

// For the text sections, search a three-byte chain to retain short
// matches through hash collisions. For large standalone files, use the
// faster four-byte chain and one direct lookup for a three-byte match.
function matchTable(input, prefix, text) {
  const short = text ? null : new Int32Array(65536).fill(-1);
  const heads = new Int32Array(65536).fill(-1);
  const previous = new Int32Array(32768);
  const start = new Uint32Array(input.length + 1);
  // Store the match once for all pricing passes. From the low bit up,
  // each entry holds a 16-bit distance, a 9-bit length and the distance
  // symbol. The last start slot gives the end of the final range.
  let matches = new Uint32Array(input.length * 3);
  let count = 0;
  function add(size, back) {
    if (count === matches.length) {
      const grown = new Uint32Array(count * 2);
      grown.set(matches);
      matches = grown;
    }
    matches[count++] = distances.symbol[back] << 25 | size << 16 | back;
  }
  for (let i = 0; i < input.length; i++) {
    start[i] = count;
    if (i + 2 >= input.length) continue;
    const key = input[i] | input[i + 1] << 8 | input[i + 2] << 16;
    const hash = Math.imul(key, 0x9e3779b1) >>> 16;
    const chain = text ? hash : Math.imul(key ^ input[i + 3] << 24, 0x9e3779b1) >>> 16;
    const first = Math.max(0, i - 32768);
    if (short) {
      const near = short[hash];
      short[hash] = i;
      if (i >= prefix && near >= first && input[i] === input[near] &&
          input[i + 1] === input[near + 1] && input[i + 2] === input[near + 2])
        add(3, i - near);
    }
    const max = i < prefix ? 0 : Math.min(258, input.length - i);
    let tried = text ? 2 : 3, left = text ? 256 : 96;
    for (let j = heads[chain]; tried < max && j >= first && left-- > 0; j = previous[j & 32767]) {
      if (input[j + tried] !== input[i + tried] || input[i] !== input[j] || input[i + 1] !== input[j + 1]) continue;
      let n = 2;
      while (n < max && input[i + n] === input[j + n]) n++;
      if (n <= tried) continue;
      add(n, i - j);
      tried = n;
    }
    previous[i & 32767] = heads[chain];
    heads[chain] = i;
  }
  start[input.length] = count;
  return { start, matches };
}

// The first pass uses fixed costs. Later passes estimate the bit cost
// from symbol frequencies and round to 1/256 bit for stable comparisons.
function prices(counts, fallback, exact) {
  const cost = new Float32Array(counts.length);
  const sum = counts.reduce((a, b) => a + b, 0);
  if (!sum) return cost.fill(fallback);
  // On the last text pass, use the actual Huffman widths. Symbols the
  // previous plan didn't use still need an estimate so they can return.
  const widths = exact ? codeWidths(counts) : undefined;
  for (let i = 0; i < cost.length; i++)
    cost[i] = widths?.[i] || Math.max(256, Math.round(256 * Math.log2(sum / (counts[i] || 0.5)))) / 256;
  return cost;
}

function planBlock(input, table, start, end, text) {
  const rounds = text ? 4 : 2;
  const best = new Float64Array(end - start + 1);
  const length = new Uint16Array(end - start);
  const distance = new Uint16Array(end - start);
  const literals = new Uint32Array(286);
  const offsets = new Uint32Array(30);
  for (let round = 0; round < rounds; round++) {
    const exact = text && round === rounds - 1;
    const litCost = prices(literals, 8, exact);
    const offsetCost = prices(offsets, 5, exact);
    for (let i = 0; i < offsetCost.length; i++) offsetCost[i] += distances.bits[i];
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
        const n = pair >>> 16 & 511;
        const gap = pair & 65535;
        const price = offsetCost[pair >>> 25];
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
export function repack(input, chunks, original, blockSize = 512 * 1024, { fragment = false } = {}) {
  if (!Number.isSafeInteger(blockSize) || blockSize <= 0) throw new Error("Invalid block size");
  if (!input.length || (!fragment && original[3] !== 0)) return original;
  const output = Buffer.alloc(original.length);
  let offset = fragment ? 0 : 10;
  if (!fragment) original.copy(output, 0, 0, offset);
  let acc = 0, fill = 0;
  function put(value, width) {
    acc |= value << fill;
    fill += width;
    while (fill >= 8) {
      if (offset < output.length) output[offset++] = acc & 255;
      acc >>>= 8;
      fill -= 8;
    }
  }
  // Limit the working set on large dictionaries. Only the preceding
  // 32 KiB can be referenced by matches in the next block.
  // Multi-section text benefits from refining the estimated symbol
  // prices. Keep two passes for large standalone downloads.
  const text = chunks.length > 1;
  let start = 0;
  for (const chunk of chunks) {
    const stop = start + chunk.length;
    while (start < stop) {
      const end = Math.min(start + blockSize, stop);
      const from = Math.max(0, start - 32768);
      const window = input.subarray(from, end);
      const prefix = start - from;
      const matches = matchTable(window, prefix, text);
      const plan = planBlock(window, matches, prefix, window.length, text);
      writeBlock(put, input, start, !fragment && end === input.length, plan);
      if (offset + 8 >= output.length) return original;
      start = end;
    }
  }
  if (fragment) {
    // Terminate the fragment like Z_FULL_FLUSH. The empty stored block
    // pads to a byte boundary without ending the DEFLATE stream.
    put(0, 3);
    if (fill) put(0, 8 - fill);
    put(0, 16);
    put(0xffff, 16);
    return output.subarray(0, offset);
  }
  if (fill) output[offset++] = acc;
  original.copy(output, offset, original.length - 8);
  return output.subarray(0, offset + 8);
}
