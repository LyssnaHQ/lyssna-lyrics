// Reserve 0 for escapes and 1..2 for two-byte codes. Fill 3..31, then
// skip the 96 ASCII bytes 32..127 so normal text passes through unchanged.
export const singleWords = 29 + 128;

export function wordCode(index: number) {
  return index < 29 ? index + 3 : index + 99;
}

// A literal is 32..127. Mark a byte's top bit if it was set already
// or if both the 32 and 64 bits are clear.
function tokenMask(chunk: number) {
  return (chunk | ~((chunk << 1) | (chunk << 2))) & 0x80808080;
}

export function expandWords(bytes: Uint8Array) {
  const { clz32 } = Math;
  let input = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const size = input.getUint32(0, true);
  // A word can write up to 3 extra bytes. Later tokens and the untouched
  // tail overwrite them, and the returned view stops at the original size.
  const output = new Uint8Array(new ArrayBuffer(size + 3), 0, size);
  let payloadEnd = input.getUint32(4, true);
  const count = input.getUint16(8, true);
  // Store the offset and length together. At most 669 words of up to
  // 255 bytes each means offsets fit comfortably in 24 bits.
  const words = new Uint32Array(wordCode(count));
  let pos = 10;
  for (let i = 0; i < count; i++) {
    words[wordCode(i)] = ((pos + 1) << 8) | bytes[pos];
    pos += 1 + bytes[pos];
  }

  // Four literal bytes at the end guarantee the last three are standalone.
  // Leave them in the unencoded tail so a four-byte read always fits.
  if (payloadEnd - pos >= 4 && !tokenMask(input.getInt32(payloadEnd - 4))) payloadEnd -= 3;
  if (bytes.length - payloadEnd < 3) {
    const padded = new Uint8Array(payloadEnd + 3);
    padded.set(bytes);
    input = new DataView(padded.buffer);
  }
  const view = new DataView(output.buffer);
  let written = 0;
  while (pos < payloadEnd) {
    // Read in big-endian order so leading zero bits count the literal prefix.
    const chunk = input.getInt32(pos);
    const mask = tokenMask(chunk);
    view.setInt32(written, chunk);
    if (!mask) {
      pos += 4;
      written += 4;
      continue;
    }
    // A full run has no token. A partial run ends at the first marked byte.
    const run = clz32(mask) >>> 3;
    written += run;
    pos += run;
    if (pos >= payloadEnd) break;
    const b = bytes[pos++];
    if (!b) output[written++] = bytes[pos++];
    else {
      const word = b > 2 ? b : b * 256 + bytes[pos++];
      const entry = words[word];
      const start = entry >>> 8;
      const length = entry & 255;
      for (let i = 0; i < length; i += 4) {
        view.setUint32(written + i, input.getUint32(start + i, true), true);
      }
      written += length;
    }
  }
  // The last read can extend into the raw tail. Restore it at its exact offset.
  const tail = bytes.subarray(payloadEnd);
  output.set(tail, size - tail.length);
  return output;
}

interface WordDecoder extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  expand(start: number, length: number, size: number): void;
}

// Use a fresh memory for each stream so concurrent panel opens cannot
// overwrite an earlier result. The module owns the pages before start.
export function expandNative(module: WebAssembly.Module, bytes: Uint8Array) {
  const { memory, expand } = new WebAssembly.Instance(module).exports as WordDecoder;
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(0, true);
  // Each region needs one extra vector. The entire allocation must
  // fit in a single Rust slice on wasm32.
  const capacity = bytes.length + size + 32;
  if (capacity >= 0x80000000) throw new RangeError("Word stream too large");
  const page = 65536;
  const start = memory.grow(Math.ceil(capacity / page)) * page;
  new Uint8Array(memory.buffer, start, bytes.length).set(bytes);
  expand(start, bytes.length, size);
  return new Uint8Array(memory.buffer, start + bytes.length + 16, size);
}
