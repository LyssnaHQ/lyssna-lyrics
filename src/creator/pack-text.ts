import { LZW_LIMIT, LZW_PREFIX } from "./unpack-text";

export function packText(text: string) {
  if (!text) return LZW_PREFIX;
  const bytes = new TextEncoder().encode(text);
  // Index (previous code, next byte) by open addressing. Codes start at
  // 256, leaving zero as an empty slot. Keep the table at most half full.
  const limit = Math.min(bytes.length, LZW_LIMIT - 256);
  const bits = 1 + Math.ceil(Math.log2(limit));
  const slots = new Uint16Array(1 << bits);
  const keys = new Uint32Array(limit);
  // Emit bounded blocks of UTF-16 code units without building an array
  // of boxed numbers or allocating for the worst-case encoded length.
  const codes = new Uint8Array(Math.min(bytes.length, 8192) * 2);
  const decoder = new TextDecoder("utf-16le");
  let result = LZW_PREFIX;
  let written = 0;
  let next = 256;
  let run = bytes[0];
  for (let i = 1; i < bytes.length; i++) {
    const byte = bytes[i];
    const key = run * 256 + byte;
    let slot = Math.imul(key, 0x9e3779b1) >>> (32 - bits);
    while (slots[slot] && keys[slots[slot] - 256] !== key) slot = (slot + 1) & (slots.length - 1);
    if (slots[slot]) {
      run = slots[slot];
      continue;
    }
    codes[written++] = run;
    codes[written++] = run >> 8;
    if (written === codes.length) {
      result += decoder.decode(codes);
      written = 0;
    }
    if (next < LZW_LIMIT) {
      keys[next - 256] = key;
      slots[slot] = next++;
    }
    run = byte;
  }
  codes[written++] = run;
  codes[written++] = run >> 8;
  return result + decoder.decode(codes.subarray(0, written));
}
