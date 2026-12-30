// Reserve 0 for escapes. A second byte after each prefix addresses 256
// words at the cost of one single-byte code.
// Keep the two-prefix layout for smaller streams and cached panels.
export const tokenSlots = 31 + 128;
export const regularLimit = tokenSlots + 2 * 255;
export const entryLimit = tokenSlots + 6 * 255;

export function pairPrefixes(count: number) {
  return count > regularLimit ? 6 : 2;
}

// Skip ASCII literals at 32..127.
export function wordCode(index: number, prefixes: number) {
  const code = index + 1 + prefixes;
  return code < 32 ? code : code + 96;
}

// A literal is 32..127. Mark a byte's top bit if it was set already
// or if both the 32 and 64 bits are clear.
function tokenMask(chunk: number) {
  return (chunk | ~((chunk << 1) | (chunk << 2))) & 0x80808080;
}

// Entry modules share the dictionary and omit the binary tail. A
// section starts at a token boundary, or zero for the first module.
export function expandSection(bytes: Uint8Array, from: number, payloadEnd: number, size: number) {
  const { clz32 } = Math;
  let input = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  // A word can write up to 7 extra bytes. Later tokens and the untouched
  // tail overwrite them, and the returned view stops at the original size.
  const output = new Uint8Array(new ArrayBuffer(size + 7), 0, size);
  const count = input.getUint16(8, true);
  // Store the offset and length together. At most 1,689 words of up to
  // 255 bytes each means offsets fit comfortably in 24 bits.
  const prefixes = pairPrefixes(count);
  const words = new Uint32Array(wordCode(count, prefixes));
  let pos = 10;
  for (let i = 0; i < count; i++) {
    words[wordCode(i, prefixes)] = ((pos + 1) << 8) | bytes[pos];
    pos += 1 + bytes[pos];
  }

  if (from) pos = from;

  // Both literal and dictionary reads can cross the end of the stream.
  // Use the raw tail as padding when it is long enough.
  if (bytes.length - payloadEnd < 7) {
    const padded = new Uint8Array(payloadEnd + 7);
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
    const run = clz32(mask) >>> 3;
    written += run;
    pos += run;
    if (!mask || pos >= payloadEnd) continue;
    // Read both possible code bytes together. A short code uses only
    // the high byte, leaving the next byte for the next iteration.
    const pair = input.getUint16(pos++);
    const b = pair >>> 8;
    if (!b) output[written++] = bytes[pos++];
    else {
      // The sign bit is 1 exactly when b is a two-byte prefix.
      const extra = (b - prefixes - 1) >>> 31;
      const word = pair >>> (8 - extra * 8);
      pos += extra;
      const entry = words[word];
      const start = entry >>> 8;
      const length = entry & 255;
      // The first eight bytes cover most words.
      view.setUint32(written, input.getUint32(start, true), true);
      view.setUint32(written + 4, input.getUint32(start + 4, true), true);
      for (let i = 8; i < length; i += 4) {
        view.setUint32(written + i, input.getUint32(start + i, true), true);
      }
      written += length;
    }
  }
  return output;
}

type WordReader = (words: Uint8Array, size: number, bodySize: number) => Uint8Array<ArrayBuffer>;

// Standalone streams store the decoded size and the end of the dictionary
// payload. Restore any raw tail in the same buffer after either reader.
export function expandWords(bytes: Uint8Array, read?: WordReader) {
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const size = input.getUint32(0, true);
  const end = input.getUint32(4, true);
  const tail = bytes.subarray(end);
  const bodySize = size - tail.length;
  if (end < 10 || end > bytes.length || bodySize < 0) throw new RangeError("Invalid panel size");
  const output = read ? read(bytes.subarray(0, end), size, bodySize) : expandSection(bytes, 0, end, size);
  output.set(tail, bodySize);
  return output;
}
