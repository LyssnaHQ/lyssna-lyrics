// Build-only dictionary from scripts/pack-words.mjs. ASCII passes through,
// 128..255 name common words, 1 and 2 select longer codes. A zero escapes
// the next byte, including UTF-8 outside the ASCII range.
export function expandWords(bytes: Uint8Array) {
  const header = new DataView(bytes.buffer, bytes.byteOffset);
  const output = new Uint8Array(header.getUint32(0, true));
  const payloadEnd = header.getUint32(4, true);
  const words = new Uint32Array(header.getUint16(8, true));
  let pos = 10;
  for (let i = 0; i < words.length; i++) {
    words[i] = pos;
    pos += 1 + bytes[pos];
  }

  let written = 0;
  while (pos < payloadEnd) {
    const b = bytes[pos++];
    if (b > 2 && b < 128) output[written++] = b;
    else if (!b) output[written++] = bytes[pos++];
    else {
      const word = b >= 128 ? b - 128 : 128 + (b - 1) * 256 + bytes[pos++];
      let start = words[word];
      const end = start + 1 + bytes[start];
      while (++start < end) output[written++] = bytes[start];
    }
  }
  // The remaining sections are binary or multilingual. Leave them intact.
  output.set(bytes.subarray(pos), written);
  return output;
}
