// The offline path uses only the default character mappings. Leave the
// configuration, replacement and slug APIs on the build machine.
export async function readingTable() {
  const { transliterate } = await import("transliteration/dist/browser/bundle.esm.min.js");
  const map = transliterate.setData();
  const pages = {};
  const han = Array(0xa000 - 0x4e00).fill("");
  for (const [char, text] of Object.entries(map)) {
    const code = char.codePointAt(0);
    if (code > 0xffff || /[^\x00-\x7f]/.test(text))
      throw new Error("Unexpected transliteration character mapping");
    if (code < 128 || !text || (code >= 0xac00 && code <= 0xd7a3)) continue;
    if (code >= 0x4e00 && code < 0xa000) han[code - 0x4e00] = text;
    else (pages[code >> 8] ??= [])[code & 255] = text;
  }

  // Many Han characters share a reading. The 240 most frequent readings
  // fit in one byte. The remaining byte prefixes encode 12-bit indices.
  const frequency = new Map();
  for (const text of han) frequency.set(text, (frequency.get(text) ?? 0) + 1);
  const terms = [...frequency.keys()].sort((a, b) => frequency.get(b) - frequency.get(a));
  if (terms.length > 240 + 4096) throw new Error("Too many distinct readings");
  const index = new Map(terms.map((text, i) => [text, i]));
  const bytes = [];
  for (const text of han) {
    const id = index.get(text);
    if (id < 240) bytes.push(id);
    else bytes.push(240 + ((id - 240) >> 8), (id - 240) & 255);
  }
  return Buffer.concat([Buffer.from(JSON.stringify({ pages, terms }) + "\n"), Buffer.from(bytes)]);
}
