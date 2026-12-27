// Reserve 0 for escapes and 1..2 for two-byte codes. Fill 3..31, then
// skip the 96 ASCII bytes 32..127 so normal text passes through unchanged.
export const singleWords = 29 + 128;

export function wordCode(index: number) {
  return index < 29 ? index + 3 : index + 99;
}

export function expandWords(bytes: Uint8Array) {
  const header = new DataView(bytes.buffer, bytes.byteOffset);
  const output = new Uint8Array(header.getUint32(0, true));
  const payloadEnd = header.getUint32(4, true);
  const count = header.getUint16(8, true);
  const words = new Uint32Array(wordCode(count));
  let pos = 10;
  for (let i = 0; i < count; i++) {
    words[wordCode(i)] = pos;
    pos += 1 + bytes[pos];
  }

  let written = 0;
  while (pos < payloadEnd) {
    const b = bytes[pos++];
    if (b >= 32 && b < 128) output[written++] = b;
    else if (!b) output[written++] = bytes[pos++];
    else {
      const word = b > 2 ? b : b * 256 + bytes[pos++];
      let start = words[word];
      const end = start + 1 + bytes[start];
      while (++start < end) output[written++] = bytes[start];
    }
  }
  // The remaining sections are binary or multilingual. Leave them intact.
  output.set(bytes.subarray(pos), written);
  return output;
}
