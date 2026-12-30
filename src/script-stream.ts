// Keep these values in sync with crates/expand-words/entry.rs. Each
// literal table has byte values 0..255 and match lengths 2..33. The
// distance table gives the number of bits below the leading one.
// Matches are at least two bytes apart, so zero reuses the last distance.
export const contextCount = 16;
export const distanceCount = 24;
export const tableBits = 10;
export const distanceBits = 7;
const distanceSlots = 1 << distanceBits;
const slots = 1 << tableBits;

// Code match distances by 32 KiB of output. Early sections have fewer
// possible back references. Very large inputs share the final group.
export function distanceGroup(at: number) {
  return Math.min(at >>> 15, distanceCount - 1);
}

// Reconstruct the canonical lookup tables. Codes come in low bit first.
// Each slot holds the symbol above the four bits consumed by the lookup.
function readTables(source: Uint8Array) {
  const groups = source[264], contexts = source[265];
  const literals = groups * distanceSlots;
  const tables = new Uint16Array(literals + contexts * slots);
  let pos = 266, base = 0;
  for (let table = 0; table < contexts + groups; table++) {
    const size = table < groups ? distanceSlots : slots;
    const count = table < groups ? 32 : 288;
    const lengths = new Uint8Array(count);
    const next = new Uint16Array(tableBits + 1);
    for (let j = 0; j < count; j++) {
      const width = (source[pos + (j >>> 1)] >>> ((j & 1) * 4)) & 15;
      lengths[j] = width;
      next[width]++;
    }
    pos += count / 2;
    let code = 0;
    for (let width = 1; width <= tableBits; width++) {
      const uses = next[width];
      next[width] = code;
      code = (code + uses) << 1;
    }
    for (let j = 0; j < count; j++) {
      const width = lengths[j];
      if (!width) continue;
      const value = next[width]++;
      let index = 0;
      for (let bit = 0; bit < width; bit++) index = (index << 1) | ((value >>> bit) & 1);
      for (; index < size; index += 1 << width)
        tables[base + index] = (j << 4) | width;
    }
    base += size;
  }
  return { tables, pos, literals };
}

// Seed lazy panels with the startup dictionary. Retain history across
// imports. A match can span a module boundary, so the next read may
// already have a few bytes of its output ready.
export function scriptBytes(source: Uint8Array, dictionary?: Uint8Array) {
  const data = new DataView(source.buffer, source.byteOffset, source.length);
  const { tables, pos, literals } = readTables(source);
  const size = data.getUint32(0, true);
  const bytes = new Uint8Array(size + 16);
  const view = new DataView(bytes.buffer);
  let bits = pos * 8, offset = data.getUint32(4, true) * 8;
  if (dictionary) bytes.set(dictionary);
  let written = dictionary?.length ?? 0, last = dictionary?.at(-1) ?? 0, distance = 0;
  return (end: number) => {
    while (written < end) {
      const base = literals + source[8 + last] * slots;
      const look = data.getUint32(bits >>> 3, true) >>> (bits & 7);
      const token = tables[base + (look & (slots - 1))];
      bits += token & 15;
      const symbol = token >>> 4;
      if (symbol < 256) {
        bytes[written++] = last = symbol;
      } else {
        const prefix = data.getUint32(offset >>> 3, true) >>> (offset & 7);
        const group = distanceGroup(written);
        const code = tables[(group << distanceBits) | (prefix & (distanceSlots - 1))];
        offset += code & 15;
        const extra = code >>> 4;
        const low = data.getUint32(offset >>> 3, true) >>> (offset & 7);
        if (extra) distance = (1 << extra) | (low & ((1 << extra) - 1));
        offset += extra;
        // Matches never overlap. Any extra bytes from the final word
        // are overwritten by the next token or fall in the padding.
        const stop = written + symbol - 254;
        view.setUint32(written, view.getUint32(written - distance, true), true);
        for (let at = written + 4; at < stop; at += 4)
          view.setUint32(at, view.getUint32(at - distance, true), true);
        written = stop;
        last = bytes[written - distance - 1];
      }
    }
    return bytes;
  };
}

interface ScriptDecoder extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  read(start: number, length: number, size: number, from: number, end: number, output: number, initial: number): void;
}

// One instance owns the tables, compressed input, word stream and a
// reusable output buffer. Blob construction copies each part before reuse.
function nativeReader(
  module: WebAssembly.Module, source: Uint8Array, size: number, capacity: number, dictionary?: Uint8Array,
) {
  const { memory, read } = new WebAssembly.Instance(module).exports as ScriptDecoder;
  const total = source.length + size + capacity + 48;
  if (total >= 0x80000000) throw new RangeError("Script too large");
  const page = 65536;
  const start = memory.grow(Math.ceil(total / page)) * page;
  const output = start + source.length + size + 32;
  new Uint8Array(memory.buffer, start, source.length).set(source);
  const words = new Uint8Array(memory.buffer, start + source.length + 16, size);
  if (dictionary) words.set(dictionary);
  function part(from: number, end: number, length: number) {
    if (length < 0 || length > capacity) throw new RangeError("Invalid module size");
    read(start, source.length, size, from, end, length, dictionary?.length ?? 0);
    return new Uint8Array(memory.buffer, output, length);
  }
  return { read: part, words };
}

export function nativeScript(module: WebAssembly.Module, source: Uint8Array, capacity: number, dictionary?: Uint8Array) {
  const size = new DataView(source.buffer, source.byteOffset, source.length).getUint32(0, true);
  return nativeReader(module, source, size, capacity, dictionary);
}

// A cached panel supplies the whole word stream as history. Use a fresh
// instance for every open, so simultaneous panels never share output.
export function nativePanel(module: WebAssembly.Module) {
  return (words: Uint8Array, size: number, bodySize: number) => {
    const reader = nativeReader(module, new Uint8Array(), words.length, size, words);
    const body = reader.read(0, words.length, bodySize);
    return new Uint8Array(body.buffer, body.byteOffset, size);
  };
}
