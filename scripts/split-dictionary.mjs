import { engineParts } from "../src/lyssna/romanization-parts.ts";
import { crc32, gunzipSync, gzipSync } from "node:zlib";

// The module can contain short stretches of linker data between tables.
// Keep those in the changing file. Combine adjacent tables before packing.
function tableRanges(module, tables) {
  const locations = tables.map(table => ({ start: module.indexOf(table), size: table.length }));
  locations.sort((a, b) => a.start - b.start);
  const ranges = [];
  for (const { start, size } of locations) {
    const last = ranges.at(-1);
    if (start < (last?.end ?? 0) || !size) throw new Error("Missing or overlapping dictionary table");
    if (last?.end === start) last.end += size;
    else ranges.push({ start, end: start + size });
  }
  return ranges;
}

// Keep one normal gzip stream. Alternating code and dictionary fragments
// end at byte boundaries, so the worker can stream them in original order
// without unpacking or copying either file first.
export function splitDictionary(module, tables, pack) {
  const empty = gzipSync(Buffer.alloc(0));
  const header = empty.subarray(0, 10);
  const tail = empty.subarray(10); // Final empty block, CRC32 and uncompressed size.
  tail.writeUInt32LE(crc32(module), tail.length - 8);
  tail.writeUInt32LE(module.length, tail.length - 4);

  const code = [header];
  const dictionary = [];
  const sizes = [];
  let at = 0;
  for (const { start, end } of tableRanges(module, tables)) {
    const before = pack(module.subarray(at, start));
    const data = pack(module.subarray(start, end));
    code.push(before);
    dictionary.push(data);
    sizes.push(before.length, data.length);
    at = end;
  }
  sizes[0] += header.length;
  code.push(pack(module.subarray(at)), tail);

  const body = Buffer.concat(code);
  const data = Buffer.concat(dictionary);
  const stream = Buffer.concat(engineParts(body, data, sizes));
  if (!gunzipSync(stream, { maxOutputLength: module.length }).equals(module))
    throw new Error("Split romanization engine differs from the original WASM");
  return { body, data, sizes };
}
