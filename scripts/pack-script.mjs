import { contextCount, tableBits } from "../src/script-stream.ts";
import { prices, tree } from "./prefix-codes.mjs";
import { groupContexts } from "./script-models.mjs";

// The startup script is much larger than the 32 KiB DEFLATE window.
// Each match is a length (2..33) and a backward distance. Never overlap
// the source and destination, so readers can copy a full word at a time.
const distanceMask = 0xffffff;

function matches(input) {
  const heads = new Uint32Array(1 << 18);
  const recent = new Uint32Array(65536);
  const previous = new Uint32Array(input.length);
  const starts = new Uint32Array(input.length + 1);
  let pairs = new Uint32Array(input.length * 2);
  let used = 0;
  function add(distance, length) {
    if (used === pairs.length) {
      const next = new Uint32Array(used * 2);
      next.set(pairs);
      pairs = next;
    }
    pairs[used++] = length << 24 | distance;
  }

  for (let i = 0; i < input.length; i++) {
    starts[i] = used;
    if (i + 1 === input.length) break;
    const pair = input.readUInt16LE(i);
    const near = recent[pair] - 1;
    recent[pair] = i + 1;
    if (near >= 0 && i - near >= 2 && i - near < 4096) add(i - near, 2);
    if (i + 2 === input.length) continue;

    const hash = Math.imul(pair | input[i + 2] << 16, 0x9e3779b1) >>> 14;
    const first = Math.max(0, i - distanceMask);
    const max = Math.min(33, input.length - i);
    let best = 2, remaining = 256;
    for (let j = heads[hash] - 1; j >= first && remaining-- && best < max; j = previous[j] - 1) {
      const stop = Math.min(max, i - j);
      if (stop <= best || input[j + best] !== input[i + best] || input.readUInt16LE(j) !== pair) continue;
      let length = 2;
      while (length < stop && input[i + length] === input[j + length]) length++;
      if (length <= best) continue;
      add(i - j, length);
      best = length;
    }
    previous[i] = heads[hash];
    heads[hash] = i + 1;
  }
  starts[input.length] = used;
  return { pairs, starts };
}

// Price each suffix from right to left. A 64-slot ring holds every
// suffix reachable by the longest match, including wraparound.
function choose(input, matches, model, plan, exact) {
  const { pairs, starts } = matches;
  const { contexts, symbols, offsets } = model;
  const literal = symbols.map(row => prices(row, 8, exact, tableBits));
  const distance = prices(offsets, 5, exact, tableBits);
  for (let i = 0; i < distance.length; i++) distance[i] += i;
  const best = new Float64Array(64);
  for (let i = input.length - 1; i >= 0; i--) {
    const row = literal[contexts[i ? input[i - 1] : 0]];
    let cost = row[input[i]] + best[(i + 1) & 63];
    let pick = 0, tried = 1;
    for (let j = starts[i]; j < starts[i + 1]; j++) {
      const pair = pairs[j], length = pair >>> 24, back = pair & distanceMask;
      const price = distance[31 - Math.clz32(back)];
      while (tried < length) {
        tried++;
        const candidate = row[254 + tried] + price + best[(i + tried) & 63];
        if (candidate < cost) {
          cost = candidate;
          pick = tried << 24 | back;
        }
      }
    }
    best[i & 63] = cost;
    plan[i] = pick;
  }
}

function frequencies(input, plan, contexts, count) {
  const symbols = Array.from({ length: count }, () => new Uint32Array(288));
  const offsets = new Uint32Array(32);
  for (let i = 0; i < input.length;) {
    const row = symbols[contexts[i ? input[i - 1] : 0]];
    if (!plan[i]) row[input[i++]]++;
    else {
      const length = plan[i] >>> 24;
      row[254 + length]++;
      offsets[31 - Math.clz32(plan[i] & distanceMask)]++;
      i += length;
    }
  }
  return { symbols, offsets, contexts };
}

function planScript(input) {
  const links = matches(input);
  const plan = new Uint32Array(input.length);
  let contexts = new Uint8Array(256);
  let model = { symbols: [new Uint32Array(288)], offsets: new Uint32Array(32), contexts };
  for (let pass = 0; pass < 5; pass++) {
    choose(input, links, model, plan, pass === 4);
    if (!pass) {
      const all = frequencies(input, plan, Uint8Array.from(contexts.keys()), 256);
      contexts = groupContexts(all.symbols, contextCount);
    }
    model = frequencies(input, plan, contexts, contextCount);
  }
  return { ...model, plan };
}

// Two independent bit streams let readers look up the next distance
// without waiting for a literal or length. Both use low bits first.
function writer() {
  const bytes = [];
  let word = 0, bits = 0;
  function put(value, width) {
    word |= value << bits;
    bits += width;
    while (bits >= 8) {
      bytes.push(word & 255);
      word >>>= 8;
      bits -= 8;
    }
  }
  return { put, finish() {
    if (bits) bytes.push(word & 255);
    return Buffer.from(bytes);
  } };
}

export function packScript(input) {
  const { plan, symbols, contexts, offsets } = planScript(input);
  const codes = symbols.map(row => tree(row, tableBits));
  const distances = tree(offsets, tableBits);
  // Size of word stream, start of distances, context for each preceding
  // byte, then four-bit widths for distances and each literal table.
  const header = Buffer.alloc(8 + 256 + 16 + 144 * contextCount);
  header.writeUInt32LE(input.length);
  header.set(contexts, 8);
  let pos = 264;
  for (const table of [distances, ...codes]) {
    const size = table === distances ? 32 : 288;
    for (let i = 0; i < size; i += 2)
      header[pos++] = (table.widths[i] ?? 0) | (table.widths[i + 1] ?? 0) << 4;
  }

  const body = writer(), extra = writer();
  for (let i = 0; i < input.length;) {
    const code = codes[contexts[i ? input[i - 1] : 0]];
    if (!plan[i]) code.write(body.put, input[i++]);
    else {
      const length = plan[i] >>> 24;
      const distance = plan[i] & distanceMask;
      const width = 31 - Math.clz32(distance);
      code.write(body.put, 254 + length);
      distances.write(extra.put, width);
      extra.put(distance - (1 << width), width);
      i += length;
    }
  }
  const stream = body.finish();
  header.writeUInt32LE(header.length + stream.length, 4);
  // Both readers may look ahead by a full 32-bit word.
  return Buffer.concat([header, stream, extra.finish(), Buffer.alloc(4)]);
}
