const digits = "0123456789abcdef";

/** Use native conversion when available, with a fallback for clamped palettes and older clients. */
export function bytesToHex(bytes: (Uint8Array | Uint8ClampedArray) & { toHex?: () => string }) {
  if (bytes.toHex) return bytes.toHex();
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    const value = bytes[i];
    hex += digits[value >> 4] + digits[value & 15];
  }
  return hex;
}
