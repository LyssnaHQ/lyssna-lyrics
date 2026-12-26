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

  // Stable sorting keeps singletons in character order. Store them in
  // reverse at the end of the dictionary so marker 255 can count down
  // from its length, without storing a separate index for each one.
  const frequency = new Map();
  for (const text of han) frequency.set(text, (frequency.get(text) ?? 0) + 1);
  const terms = [...frequency.keys()].sort((a, b) => frequency.get(b) - frequency.get(a));
  if (terms.some(text => /[^A-Za-z]/.test(text))) throw new Error("Invalid Han reading");
  const repeated = terms.findLastIndex(text => frequency.get(text) > 1) + 1;
  if (repeated > 240 + 15 * 256) throw new Error("Too many repeated readings");
  const dictionary = terms.slice(0, repeated).concat(terms.slice(repeated).reverse());
  const index = new Map(terms.map((text, i) => [text, i]));

  // Keep one byte per character. Uncommon repeated readings use a second
  // byte in a separate stream with its own compression frequencies.
  const codes = Buffer.alloc(han.length);
  const extra = [];
  for (const [i, text] of han.entries()) {
    const id = index.get(text);
    if (id >= repeated) codes[i] = 255;
    else if (id < 240) codes[i] = id;
    else {
      codes[i] = 240 + ((id - 240) >> 8);
      extra.push((id - 240) & 255);
    }
  }
  // Separate ASCII readings, pages and binary indices with distinct
  // control bytes. Missing page entries are empty, including sparse gaps.
  const rowsByPage = Object.entries(pages).map(([id, values]) => "\x01" + id + "\0" + packPage(values));
  return [dictionary.join("\0"), rowsByPage.join("") + "\x02", codes, Buffer.from(extra)];
}
