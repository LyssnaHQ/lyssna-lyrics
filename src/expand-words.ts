// Reserve 0 for escapes and 1..2 for two-byte codes. Fill 3..31, then
// skip the 96 ASCII bytes 32..127 so normal text passes through unchanged.
export const singleWords = 29 + 128;

export function wordCode(index: number) {
  return index < 29 ? index + 3 : index + 99;
}

export function expandWords(bytes: Uint8Array) {
  let input = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const size = input.getUint32(0, true);
  // Each word copies four bytes at a time. Any extra bytes get overwritten
  // by the next token or tail, or stay outside the returned view.
  const output = new Uint8Array(new ArrayBuffer(size + 3), 0, size);
  const payloadEnd = input.getUint32(4, true);
  const count = input.getUint16(8, true);
  // Store the offset and length together. At most 669 words of up to
  // 255 bytes each means offsets fit comfortably in 24 bits.
  const words = new Uint32Array(wordCode(count));
  let pos = 10;
  for (let i = 0; i < count; i++) {
    words[wordCode(i)] = ((pos + 1) << 8) | bytes[pos];
    pos += 1 + bytes[pos];
  }

  // Only tiny payloads lack three readable bytes after the dictionary.
  if (bytes.length - pos < 3) {
    const padded = new Uint8Array(pos + 3);
    padded.set(bytes);
    input = new DataView(padded.buffer);
  }
  const view = new DataView(output.buffer);
  let written = 0;
  while (pos < payloadEnd) {
    // Four literal bytes have no high bits set before or after subtracting
    // 32 from each byte. A borrow marks the first byte below 32.
    if (pos + 4 <= payloadEnd) {
      const chunk = input.getUint32(pos, true);
      if (!((chunk | (chunk - 0x20202020)) & 0x80808080)) {
        view.setUint32(written, chunk, true);
        written += 4;
        pos += 4;
        continue;
      }
    }
    const b = bytes[pos++];
    if (b >= 32 && b < 128) output[written++] = b;
    else if (!b) output[written++] = bytes[pos++];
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
  // The remaining sections are binary or multilingual. Leave them intact.
  output.set(bytes.subarray(pos), written);
  return output;
}
