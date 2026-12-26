// LZW over UTF-8 with one character per code. Codes stop short of the
// surrogate range, which storage may not hand back unchanged.
const MARK = "\u0001lzw:";
const CODES = 0xd800;

export const isPacked = (value: string) => value.startsWith(MARK);

export function packText(text: string) {
  if (!text) return MARK;
  const bytes = new TextEncoder().encode(text);
  // Index (previous code, next byte) by open addressing. Codes start at
  // 256, leaving zero as an empty slot. Keep the table at most half full.
  const limit = Math.min(bytes.length, CODES - 256);
  const bits = 1 + Math.ceil(Math.log2(limit));
  const slots = new Uint16Array(1 << bits);
  const keys = new Uint32Array(limit);
  // Emit bounded blocks of UTF-16 code units without building an array
  // of boxed numbers or allocating for the worst-case encoded length.
  const codes = new Uint8Array(Math.min(bytes.length, 8192) * 2);
  const decoder = new TextDecoder("utf-16le");
  let result = MARK;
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
    if (next < CODES) {
      keys[next - 256] = key;
      slots[slot] = next++;
    }
    run = byte;
  }
  codes[written++] = run;
  codes[written++] = run >> 8;
  return result + decoder.decode(codes.subarray(0, written));
}

/** Text that was never packed comes back as it is; damaged text throws. */
export function unpackText(value: string) {
  if (!isPacked(value)) return value;
  // Code 256 is the first decoded phrase plus the first byte of the
  // second. Every later code follows the same pattern, so two consecutive
  // offsets identify the whole phrase in the output we already have.
  const count = value.length - MARK.length;
  const offsets = new Uint32Array(Math.min(count, CODES - 255));
  let out = new Uint8Array(count * 8);
  let size = 0;
  for (let index = 0; index < count; index++) {
    const code = value.charCodeAt(MARK.length + index);
    if (index < offsets.length) offsets[index] = size;
    if (code >= CODES || code >= 256 + index) throw new Error("Damaged save");
    const start = code < 256 ? 0 : offsets[code - 256];
    const length = code < 256 ? 1 : offsets[code - 255] - start + 1;
    const end = size + length;
    if (end > out.length) {
      const grown = new Uint8Array(Math.max(end, out.length * 2));
      grown.set(out);
      out = grown;
    }
    if (code < 256) out[size] = code;
    // Forward copying also handles the newest code, whose last byte
    // repeats the first byte being written at this very position.
    else for (let i = 0; i < length; i++) out[size + i] = out[start + i];
    size = end;
  }
  return new TextDecoder().decode(out.subarray(0, size));
}
