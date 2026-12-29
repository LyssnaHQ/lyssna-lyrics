import { contextCount, distanceCount, distanceGroup, distanceBits, tableBits } from "../src/script-stream.ts";
import { prices, tree } from "./prefix-codes.mjs";
import { groupContexts } from "./script-models.mjs";

// The startup script is much larger than the 32 KiB DEFLATE window.
// Each match is a length (2..33) and a backward distance. Never overlap
// the source and destination, so readers can copy a full word at a time.
const distanceMask = 0xffffff;
const passes = 4;

function hashQuad(value) {
  return Math.imul(value, 0x9e3779b1) >>> 14;
}

function matches(input) {
  // Only the nearest pair and triple matter. Search for longer runs
  // in four-byte chains to skip common short prefixes.
  const data = new DataView(input.buffer, input.byteOffset, input.length);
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
    const pair = data.getUint16(i, true);
    const near = recent[pair] - 1;
    // Insert one step late so a distance of one can't hide a valid pair.
    if (i) recent[data.getUint16(i - 1, true)] = i;
    if (near >= 0 && i - near < 65536) add(i, i - near, 2);
    if (i + 2 === input.length) continue;

    const third = input[i + 2];
    const key = Math.imul(pair | third << 16, 0x9e3779b1) >>> 15;
    const first = Math.max(0, i - distanceMask);
    let remaining = 1024;
    for (let j = triples[key] - 1; j >= first && remaining--; j = previousTriple[j] - 1) {
      if (i - j >= 3 && input[j + 2] === third && data.getUint16(j, true) === pair) {
        add(i, i - j, 3);
        break;
      }
    }
    previousTriple[i] = triples[key];
    triples[key] = i + 1;
    if (i + 3 === input.length) continue;

    const quad = data.getUint32(i, true);
    const hash = hashQuad(quad);
    const max = Math.min(33, input.length - i);
    let best = 3, shift = 0, cursor = quads[hash] - 1;
    remaining = 1024;
    while (cursor >= first && remaining--) {
      const j = cursor;
      cursor = previousQuad[j + shift] - 1 - shift;
      const stop = Math.min(max, i - j);
      if (stop <= best || input[j + best] !== input[i + best] || data.getUint32(j, true) !== quad) continue;
      let length = 4;
      while (length < stop && input[i + length] === input[j + length]) length++;
      if (length <= best) continue;
      add(i, i - j, length);
      if (length === max) break;
      best = length;

      // Any longer match must contain every four-byte slice through
      // the next byte. Jump to the earliest of their latest candidates.
      // Known slices can start at j's predecessor. For the new slice
      // use its bucket head, which may be newer than j.
      shift = length - 3;
      cursor = quads[hashQuad(data.getUint32(i + shift, true))] - 1 - shift;
      for (let k = 0; k <= length - 4; k++) {
        const earlier = previousQuad[j + k] - 1 - k;
        if (earlier < cursor) {
          shift = k;
          cursor = earlier;
        }
      }
    }
    previousQuad[i] = quads[hash];
    quads[hash] = i + 1;
  }
  starts[input.length] = used;
  return { pairs, starts };
}

function priceModel({ symbols, offsets }, exact) {
  const literal = symbols.map(row => {
    const costs = prices(row, 7, exact, tableBits);
    // Charge for decoder iterations. A match advances several bytes.
    for (let i = 0; i < costs.length; i++) costs[i] += i < 256 ? 0.5 : 0.25;
    return costs;
  });
  const distance = offsets.map(row => {
    const costs = prices(row, 4, exact, distanceBits);
    for (let width = 0; width < costs.length; width++) costs[width] += width;
    return costs;
  });
  return { literal, distance };
}

// Price the best prefix ending at each byte. A 128-slot ring covers
// two matches of up to 33 bytes and the seven literals between them.
function choose(input, { pairs, starts }, model, plan, path, trail, pass, start) {
  const { contexts } = model;
  const { literal, distance } = priceModel(model, pass === passes - 1);
  const best = new Float64Array(128).fill(Infinity);
  const recent = new Uint32Array(128);

  function offer(end, cost, back, edge, first = 0) {
    const slot = end & 127;
    if (cost >= best[slot]) return;
    best[slot] = cost;
    recent[slot] = back;
    path[end] = edge;
    trail[end] = first;
  }

  // Callers already matched the first byte at this distance.
  function offerRepeat(pos, back, cost, first) {
    const row = literal[contexts[input[pos - 1]]];
    const price = cost + distance[distanceGroup(pos)][0];
    const stop = Math.min(33, input.length - pos, back);
    for (let size = 2; size <= stop; size++) {
      if (input[pos + size - 1] !== input[pos + size - 1 - back]) break;
      offer(pos + size, price + row[254 + size], back, size << 24 | back, first);
    }
  }

  // A slightly more expensive prefix can win if the same distance
  // works again after a few literals. Check its first repeat before
  // discarding that distance. Limit extra work to an eight-bit margin.
  function repeatAfter(next, length, back, costThrough) {
    if (costThrough >= best[next & 127] + 8) return;
    const limit = Math.min(next + 7, input.length - 2);
    for (let pos = next + 1; pos <= limit; pos++) {
      if (input[pos] !== input[pos - back] || input[pos + 1] !== input[pos + 1 - back]) continue;
      let repeat = costThrough;
      for (let k = next; k < pos; k++) repeat += literal[contexts[input[k - 1]]][input[k]];
      // Five bits for length minus two and three for a nonzero gap.
      offerRepeat(pos, back, repeat, (length - 2) << 3 | (pos - next));
      break;
    }
  }

  best[start & 127] = 0;
  for (let i = start; i < input.length; i++) {
    const row = literal[contexts[i ? input[i - 1] : 0]];
    const widths = distance[distanceGroup(i)];
    const cost = best[i & 127], previous = recent[i & 127];
    best[i & 127] = Infinity;
    offer(i + 1, cost + row[input[i]], previous, 0);

    let tried = 1;
    for (let j = starts[i]; j < starts[i + 1]; j++) {
      const pair = pairs[j], length = pair >>> 24, back = pair & distanceMask;
      const price = cost + widths[distanceWidth(back, previous)];
      while (tried < length) {
        tried++;
        offer(i + tried, price + row[254 + tried], back, tried << 24 | back);
      }
      if (pass >= 2) repeatAfter(i + length, length, back, price + row[254 + length]);
    }
    // A repeated distance may beat a closer match even for short runs.
    if (previous && input[i] === input[i - previous]) offerRepeat(i, previous, cost, 0);
  }
  tracePlan(plan, path, trail, start);
}

function tracePlan(plan, path, trail, start) {
  for (let i = plan.length; i > start;) {
    const edge = path[i], first = trail[i];
    i -= (edge >>> 24) || 1;
    plan[i] = edge;
    if (first) {
      // Restore the gap and the earlier match at the same distance.
      for (let n = first & 7; n; n--) plan[--i] = 0;
      const length = (first >>> 3) + 2;
      i -= length;
      plan[i] = length << 24 | (edge & distanceMask);
    }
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

function frequencies(input, plan, contexts, count, start) {
  const model = emptyModel(contexts, count);
  const { symbols, offsets } = model;
  let previous = 0;
  for (let i = start; i < input.length;) {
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

function planScript(input, start = 0) {
  // Each literal table costs 144 bytes. Give smaller streams fewer
  // tables so that they still have enough symbols to train each one.
  const count = Math.min(contextCount, Math.max(1, Math.ceil((input.length - start) / 12_288)));
  const links = matches(input);
  const plan = new Uint32Array(input.length);
  let contexts = new Uint8Array(256);
  const path = new Uint32Array(input.length + 1);
  const trail = new Uint8Array(input.length + 1);
  let model = emptyModel(contexts, 1);
  // Train the tables twice before considering pairs of matches.
  for (let pass = 0; pass < passes; pass++) {
    choose(input, links, model, plan, path, trail, pass, start);
    if (!pass) {
      const all = frequencies(input, plan, Uint8Array.from(contexts.keys()), 256, start);
      contexts = groupContexts(all.symbols, count);
    }
    model = frequencies(input, plan, contexts, count, start);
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

// An optional dictionary prefix is available as history to both readers.
// Matches may refer to it, but its bytes are only stored in the first stream.
export function packScript(input, start = 0) {
  const { plan, symbols, contexts, offsets } = planScript(input, start);
  const codes = symbols.map(row => tree(row, tableBits));
  const groups = distanceGroup(Math.max(0, input.length - 1)) + 1;
  const distances = offsets.slice(0, groups).map(row => tree(row, distanceBits));
  // Size of word stream, start of distances, context for each preceding
  // byte, two table counts, then four-bit widths for both sets of tables.
  const header = Buffer.alloc(8 + 256 + 2 + 16 * distances.length + 144 * codes.length);
  header.writeUInt32LE(input.length);
  header.set(contexts, 8);
  header[264] = distances.length;
  header[265] = codes.length;
  let pos = 266;
  function writeWidths(table, size) {
    for (let i = 0; i < size; i += 2)
      header[pos++] = (table.widths[i] ?? 0) | (table.widths[i + 1] ?? 0) << 4;
  }
  for (const table of distances) writeWidths(table, 32);
  for (const table of codes) writeWidths(table, 288);

  const body = writer(), extra = writer();
  let previous = 0;
  for (let i = start; i < input.length;) {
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
