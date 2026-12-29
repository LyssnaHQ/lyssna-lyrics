import { codeWidths, lengths, distances, writeBlock } from "./deflate-block.mjs";

// For the text sections, search a three-byte chain to retain short
// matches through hash collisions. For large standalone files, use the
// faster four-byte chain and one direct lookup for a three-byte match.
function createTable(input, text, capacity) {
  // Store positions plus one so zero means "no history". Chain links
  // store distances. Anything beyond 32 KiB ends the search.
  const Position = input.length > 0xffffffff ? Float64Array : Uint32Array;
  const short = text ? null : new Position(65536);
  const heads = new Position(65536);
  const previous = new Uint16Array(32768);
  // Each position can improve the match length at most 256 times.
  const counts = new Uint16Array(capacity);
  // Store the match once for all pricing passes. From the low bit up,
  // each entry holds a 16-bit distance, a 9-bit length and the distance
  // symbol. The planner consumes each position's matches in order.
  const matches = new Uint32Array(Math.ceil(capacity * (text ? 1.5 : 2)));
  return { short, heads, previous, counts, matches, count: 0 };
}

function matchTable(input, from, end, table) {
  const { short, heads, previous, counts } = table;
  const width = short ? 4 : 3;
  const mask = short ? -1 : 0xffffff;
  const bytes = new DataView(input.buffer, input.byteOffset, input.length);
  let { matches } = table;
  let count = 0;
  function add(size, back) {
    if (count === matches.length) {
      const grown = new Uint32Array(count * 2);
      grown.set(matches);
      matches = grown;
    }
    matches[count++] = distances.symbol[back] << 25 | size << 16 | back;
  }

  // Index positions at the end of a block too. They can match in the
  // next block, but matches here must stop at this block's end.
  for (let i = from; i < end; i++) {
    if (i + 2 >= input.length) { counts[i - from] = 0; continue; }
    const start = count;
    // Earlier positions always have four readable bytes. Only the last
    // three-byte key of the input needs a shorter read.
    const word = i + 3 < input.length
      ? bytes.getInt32(i, true)
      : bytes.getUint16(i, true) | input[i + 2] << 16;
    const key = word & mask;
    const chain = Math.imul(key, 0x9e3779b1) >>> 16;
    const head = heads[chain] - 1;
    const first = Math.max(0, i - 32768);
    if (short) {
      const prefix = word & 0xffffff;
      const hash = Math.imul(prefix, 0x9e3779b1) >>> 16;
      const near = short[hash] - 1;
      short[hash] = i + 1;
      if (i + 2 < end && near >= first) {
        // If the nearest four-byte match is the same, the planner
        // already considers its three-byte prefix at the same price.
        const other = bytes.getInt32(near, true);
        const covered = near === head && i + 3 < end && other === word;
        if (!covered && (other & 0xffffff) === prefix) add(3, i - near);
      }
    }
    const max = Math.min(258, end - i);
    let tried = width - 1, left = short ? 96 : 256;
    for (let j = tried < max ? head : -1; j >= first && left-- > 0; j -= previous[j & 32767]) {
      if (input[j + tried] !== input[i + tried] || (bytes.getInt32(j, true) & mask) !== key) continue;
      let n = width;
      while (n < max && input[i + n] === input[j + n]) n++;
      if (n <= tried) continue;
      add(n, i - j);
      if (n === max) break;
      tried = n;
    }
    previous[i & 32767] = Math.min(32769, i - head);
    heads[chain] = i + 1;
    counts[i - from] = count - start;
  }
  table.count = count;
  table.matches = matches;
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
  // A DEFLATE match spans at most 258 bytes. The next 258 suffix prices
  // fit in a 512-slot ring even as we wrap during a right-to-left pass.
  const best = new Float64Array(512);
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
    // Walk the positions backwards, but keep the closest match first
    // when several distances cover the same lengths.
    let cursor = table.count;
    best[(end - start) & 511] = 0;
    for (let i = end - 1; i >= start; i--) {
      const at = i - start;
      let cost = litCost[input[i]] + best[(at + 1) & 511];
      let size = 1, back = 0, tried = 2;
      const stop = cursor;
      cursor -= table.counts[at];
      for (let k = cursor; k < stop; k++) {
        const pair = table.matches[k];
        const n = pair >>> 16 & 511;
        const gap = pair & 65535;
        const price = offsetCost[pair >>> 25];
        while (tried < n) {
          tried++;
          const candidate = price + matchCost[tried] + best[(at + tried) & 511];
          if (candidate < cost) { cost = candidate; size = tried; back = gap; }
        }
      }
      best[at & 511] = cost;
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
  const largest = chunks.reduce((size, chunk) => Math.max(size, chunk.length), 0);
  const table = createTable(input, text, Math.min(largest, blockSize));
  let start = 0;
  for (const chunk of chunks) {
    const stop = start + chunk.length;
    while (start < stop) {
      const end = Math.min(start + blockSize, stop);
      matchTable(input, start, end, table);
      const plan = planBlock(input, table, start, end, text);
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
