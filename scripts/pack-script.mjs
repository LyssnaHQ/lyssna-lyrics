import { contextCount, distanceCount, distanceGroup, distanceBits, tableBits } from "../src/script-stream.ts";
import { prices, tree } from "./prefix-codes.mjs";
import { groupContexts } from "./script-models.mjs";

// The startup script is much larger than the 32 KiB DEFLATE window.
// Each match is a length (2..33) and a backward distance. Never overlap
// the source and destination, so readers can copy a full word at a time.
const distanceMask = 0xffffff;

function matches(input) {
  // Only the nearest pair and triple matter. Search for longer runs
  // in a separate four-byte chain to skip common short prefixes.
  const recent = new Uint32Array(65536);
  const triples = new Uint32Array(1 << 17);
  const previousTriple = new Uint32Array(input.length);
  const quads = new Uint32Array(1 << 18);
  const previousQuad = new Uint32Array(input.length);
  const starts = new Uint32Array(input.length + 1);
  let pairs = new Uint32Array(input.length * 2);
  let used = 0;
  function add(i, distance, length) {
    // A longer match at the same distance already covers the shorter one.
    if (used !== starts[i] && (pairs[used - 1] & distanceMask) === distance) used--;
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
    // Insert one step late so a distance of one can't hide a valid pair.
    if (i) recent[input.readUInt16LE(i - 1)] = i;
    if (near >= 0 && i - near < 65536) add(i, i - near, 2);
    if (i + 2 === input.length) continue;

    const third = input[i + 2];
    const key = Math.imul(pair | third << 16, 0x9e3779b1) >>> 15;
    const first = Math.max(0, i - distanceMask);
    let remaining = 1024;
    for (let j = triples[key] - 1; j >= first && remaining--; j = previousTriple[j] - 1) {
      if (i - j >= 3 && input[j + 2] === third && input.readUInt16LE(j) === pair) {
        add(i, i - j, 3);
        break;
      }
    }
    previousTriple[i] = triples[key];
    triples[key] = i + 1;
    if (i + 3 === input.length) continue;

    const quad = input.readUInt32LE(i);
    const hash = Math.imul(quad, 0x9e3779b1) >>> 14;
    const max = Math.min(33, input.length - i);
    let best = 3;
    remaining = 1024;
    for (let j = quads[hash] - 1; j >= first && remaining-- && best < max; j = previousQuad[j] - 1) {
      const stop = Math.min(max, i - j);
      if (stop <= best || input[j + best] !== input[i + best] || input.readUInt32LE(j) !== quad) continue;
      let length = 4;
      while (length < stop && input[i + length] === input[j + length]) length++;
      if (length <= best) continue;
      add(i, i - j, length);
      best = length;
    }
    previousQuad[i] = quads[hash];
    quads[hash] = i + 1;
  }
  starts[input.length] = used;
  return { pairs, starts };
}

// Price the best prefix ending at each byte. A 64-slot ring covers the
// longest match. Keep its incoming edge to trace back the chosen path.
function choose(input, matches, model, plan, path, exact) {
  const { pairs, starts } = matches;
  const { contexts, symbols, offsets } = model;
  const literal = symbols.map(row => prices(row, 8, exact, tableBits));
  const distance = offsets.map(row => {
    const costs = prices(row, 5, exact, distanceBits);
    for (let width = 0; width < costs.length; width++) costs[width] += width;
    return costs;
  });
  const best = new Float64Array(64).fill(Infinity);
  const recent = new Uint32Array(64);
  function offer(end, cost, back, edge) {
    const slot = end & 63;
    if (cost >= best[slot]) return;
    best[slot] = cost;
    recent[slot] = back;
    path[end] = edge;
  }

  best[0] = 0;
  for (let i = 0; i < input.length; i++) {
    const row = literal[contexts[i ? input[i - 1] : 0]];
    const widths = distance[distanceGroup(i)];
    const cost = best[i & 63], previous = recent[i & 63];
    best[i & 63] = Infinity;
    // A small premium on literals favors fewer decoder iterations.
    offer(i + 1, cost + row[input[i]] + 0.375, previous, 0);

    let tried = 1;
    for (let j = starts[i]; j < starts[i + 1]; j++) {
      const pair = pairs[j], length = pair >>> 24, back = pair & distanceMask;
      const price = cost + widths[distanceWidth(back, previous)];
      while (tried < length) {
        tried++;
        offer(i + tried, price + row[254 + tried], back, tried << 24 | back);
      }
    }
    // A repeated distance may beat a closer match even for short runs.
    if (!previous || input[i] !== input[i - previous]) continue;
    const stop = Math.min(33, input.length - i, previous);
    for (let size = 2; size <= stop; size++) {
      if (input[i + size - 1] !== input[i + size - 1 - previous]) break;
      offer(i + size, cost + row[254 + size] + widths[0], previous, size << 24 | previous);
    }
  }
  for (let i = input.length; i;) {
    const edge = path[i];
    i -= (edge >>> 24) || 1;
    plan[i] = edge;
  }
}

function distanceWidth(back, previous) {
  return back === previous ? 0 : 31 - Math.clz32(back);
}

function emptyModel(contexts, count) {
  const symbols = Array.from({ length: count }, () => new Uint32Array(288));
  const offsets = Array.from({ length: distanceCount }, () => new Uint32Array(32));
  return { symbols, offsets, contexts };
}

function frequencies(input, plan, contexts, count) {
  const model = emptyModel(contexts, count);
  const { symbols, offsets } = model;
  let previous = 0;
  for (let i = 0; i < input.length;) {
    const row = symbols[contexts[i ? input[i - 1] : 0]];
    if (!plan[i]) row[input[i++]]++;
    else {
      const length = plan[i] >>> 24;
      row[254 + length]++;
      const distance = plan[i] & distanceMask;
      offsets[distanceGroup(i)][distanceWidth(distance, previous)]++;
      previous = distance;
      i += length;
    }
  }
  return model;
}

function planScript(input) {
  const links = matches(input);
  const plan = new Uint32Array(input.length);
  let contexts = new Uint8Array(256);
  const path = new Uint32Array(input.length + 1);
  let model = emptyModel(contexts, 1);
  for (let pass = 0; pass < 5; pass++) {
    choose(input, links, model, plan, path, pass === 4);
    if (!pass) {
      const all = frequencies(input, plan, Uint8Array.from(contexts.keys()), 256);
      contexts = groupContexts(all.symbols, contextCount);
    }
    model = frequencies(input, plan, contexts, contextCount);
  }
  return { ...model, plan };
}

// Literal/length and distance streams both use the low bits first.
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
  const distances = offsets.map(row => tree(row, distanceBits));
  // Size of word stream, start of distances, context for each preceding
  // byte, then four-bit widths for distances and each literal table.
  const header = Buffer.alloc(8 + 256 + 16 * distanceCount + 144 * contextCount);
  header.writeUInt32LE(input.length);
  header.set(contexts, 8);
  let pos = 264;
  function writeWidths(table, size) {
    for (let i = 0; i < size; i += 2)
      header[pos++] = (table.widths[i] ?? 0) | (table.widths[i + 1] ?? 0) << 4;
  }
  for (const table of distances) writeWidths(table, 32);
  for (const table of codes) writeWidths(table, 288);

  const body = writer(), extra = writer();
  let previous = 0;
  for (let i = 0; i < input.length;) {
    const code = codes[contexts[i ? input[i - 1] : 0]];
    if (!plan[i]) code.write(body.put, input[i++]);
    else {
      const length = plan[i] >>> 24;
      const distance = plan[i] & distanceMask;
      const width = distanceWidth(distance, previous);
      previous = distance;
      code.write(body.put, 254 + length);
      distances[distanceGroup(i)].write(extra.put, width);
      if (width) extra.put(distance - (1 << width), width);
      i += length;
    }
  }
  const stream = body.finish();
  header.writeUInt32LE(header.length + stream.length, 4);
  // Both readers may look ahead by a full 32-bit word.
  return Buffer.concat([header, stream, extra.finish(), Buffer.alloc(4)]);
}
