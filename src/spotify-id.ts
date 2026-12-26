const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
// Eight base-62 digits fit exactly in a Number. The full 128-bit ID needs BigInt.
const radix = 62n ** 8n;

/** Convert a validated 22-character Spotify ID to its metadata path segment. */
export function spotifyHex(id: string) {
  function group(start: number, end: number) {
    let value = 0;
    for (let i = start; i < end; i++) {
      const code = id.charCodeAt(i);
      // Spotify orders digits first, then lowercase and finally uppercase.
      const digit = code <= 57 ? code - 48 : code <= 90 ? code - 65 + 36 : code - 97 + 10;
      value = value * 62 + digit;
    }
    return BigInt(value);
  }

  const value = (group(0, 6) * radix + group(6, 14)) * radix + group(14, 22);
  if (value < 1n << 128n) return value.toString(16).padStart(32, "0");
}

/** Convert a 16-byte artist GID from Spotify metadata back to a catalogue ID. */
export function spotifyId(hex: string) {
  let value = BigInt("0x" + hex);
  let id = "";
  for (let remaining = 22; remaining > 0; remaining -= 8) {
    let group = Number(value % radix);
    for (let i = 0; i < Math.min(8, remaining); i++) {
      id = alphabet[group % 62] + id;
      group = Math.floor(group / 62);
    }
    value /= radix;
  }
  return id;
}
