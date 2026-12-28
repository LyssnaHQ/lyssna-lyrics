// Unicode encodes Braille dots as bits 0..7. The transliteration
// dictionary gives special readings to the 64 six-dot patterns.
export function fillDerivedReadings(id: number, values: string[]) {
  if (id === 0x28) {
    for (let pattern = 64; pattern < 256; pattern++) {
      let dots = "[d";
      for (let bit = 0; bit < 8; bit++) {
        if (pattern & (1 << bit)) dots += bit + 1;
      }
      values[pattern] = dots + "]";
    }
  }
  // U+FF01..FF5E are fullwidth forms of printable ASCII.
  if (id === 0xff) {
    for (let i = 1; i <= 94; i++) values[i] = String.fromCharCode(i + 32);
  }
}
