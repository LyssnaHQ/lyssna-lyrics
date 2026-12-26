import { readFile } from "node:fs/promises";

// Adjacent entries in a script often share a prefix. Codes 3 through 9
// reuse up to seven characters from the previous entry on this page.
// Each page can still be split independently on its first lookup.
function packPage(values) {
  return values.map((text, index) => {
    const previous = values[index - 1];
    if (!previous) return text;
    let length = 0;
    while (length < 7 && length < text.length && text[length] === previous[length]) length++;
    return length ? String.fromCharCode(2 + length) + text.slice(length) : text;
  }).join("\0");
}

// Rows are keyed by their first Unicode code point, with 16 entries in
// ascending order. Hangul is calculated directly by the offline reader.
export async function readingTable(path) {
  const rows = JSON.parse(await readFile(path, "utf8"));
  const pages = {};
  const han = Array(0xa000 - 0x4e00).fill("");
  for (const [start, row] of Object.entries(rows)) {
    const base = parseInt(start, 16);
    if (!/^[0-9A-F]{3}0$/.test(start) || row.length !== 16) throw new Error("Invalid reading row");
    for (const [index, text] of row.entries()) {
      if (!text) continue;
      if (/[^\x0a-\x7f]/.test(text)) throw new Error("Invalid reading text");
      const code = base + index;
      if (code >= 0x4e00 && code < 0xa000) han[code - 0x4e00] = text;
      else (pages[code >> 8] ??= [])[code & 255] = text;
    }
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
  // Separate ASCII readings, pages and binary indices with distinct
  // control bytes. Missing page entries are empty, including sparse gaps.
  const rowsByPage = Object.entries(pages).map(([id, values]) => "\x01" + id + "\0" + packPage(values));
  return [terms.join("\0"), rowsByPage.join("") + "\x02", Buffer.from(bytes)];
}
