// LZW over UTF-8 with one character per code. Codes stop short of the
// surrogate range, which storage may not hand back unchanged.
export const LZW_PREFIX = "\u0001lzw:";
export const LZW_LIMIT = 0xd800;

export const isPacked = (value: string) => value.startsWith(LZW_PREFIX);

/** Text that was never packed comes back as it is; damaged text throws. */
export function unpackText(value: string) {
  if (!isPacked(value)) return value;
  // Code 256 is the first decoded phrase plus the first byte of the
  // second. Every later code follows the same pattern, so two consecutive
  // offsets identify the whole phrase in the output we already have.
  const count = value.length - LZW_PREFIX.length;
  const offsets = new Uint32Array(Math.min(count, LZW_LIMIT - 255));
  let out = new Uint8Array(count * 8);
  let size = 0;
  for (let index = 0; index < count; index++) {
    const code = value.charCodeAt(LZW_PREFIX.length + index);
    if (index < offsets.length) offsets[index] = size;
    if (code >= LZW_LIMIT || code >= 256 + index) throw new Error("Damaged save");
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
