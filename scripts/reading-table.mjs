import { readFile } from "node:fs/promises";
import { fillDerivedReadings } from "../src/lyssna/derived-readings.ts";

// Mark the first letter or store a prefix length of up to seven.
// Zero means empty and eight lowercases the previous reading.
function packPage(values) {
  const packed = Array.from(values, (text, index) => {
    if (!text) return "\0";
    const previous = values[index - 1];
    // Storing single letters directly lets the reader reuse single-character strings.
    if (text.length > 1 && previous && previous !== text && previous.toLowerCase() === text) return "\x08";
    let length = 0;
    if (previous) {
      while (length < 7 && length < text.length && text[length] === previous[length]) length++;
    }
    return length ? String.fromCharCode(length) + text.slice(length)
      : String.fromCharCode(text.charCodeAt(0) | 128) + text.slice(1);
  }).join("");
  const data = Buffer.alloc(2 + packed.length);
  data.writeUInt16LE(packed.length);
  data.write(packed, 2, "latin1");
  return data;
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
      if (code >= 0x4e00 && code <= 0x9ffc) han[code - 0x4e00] = text;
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
  // Reserve 254 for a repeated neighbor and 255 for singletons.
  // Every direct code we give up buys 256 extended codes.
  const direct = Math.min(254, 254 - Math.ceil((repeated - 254) / 255));
  if (terms.length > 1024) throw new Error("Han index needs more than 10 bits");
  // Sort within each code width. Adjacent readings share more letters
  // without moving a common term into the two-byte stream.
  const dictionary = [
    ...terms.slice(0, Math.min(direct, repeated)).sort(),
    ...terms.slice(direct, repeated).sort(),
    ...terms.slice(repeated).reverse(),
  ];
  const index = new Map(dictionary.map((text, i) => [text, i]));

  // Keep one byte per character. Uncommon repeated readings use a second
  // byte in a separate stream with its own compression frequencies.
  const codes = Buffer.alloc(han.length);
  const extra = [];
  for (const [i, text] of han.entries()) {
    const id = index.get(text);
    if (i && text === han[i - 1]) codes[i] = 254;
    else if (id >= repeated) codes[i] = 255;
    else if (id < direct) codes[i] = id;
    else {
      codes[i] = direct + ((id - direct) >> 8);
      extra.push((id - direct) & 255);
    }
  }
  // A length prefix lets the reader skip untouched pages without scanning.
  const entries = Object.entries(pages);
  const chunks = [Buffer.from([direct, entries.length])];
  for (const [id, values] of entries) {
    // Only omit ranges that the reader can reproduce exactly.
    const generated = [];
    fillDerivedReadings(Number(id), generated);
    generated.forEach((value, index) => {
      if (value !== values[index]) throw new Error("Unexpected generated reading on page " + id);
      values[index] = "";
    });
    const end = values.findLastIndex(Boolean) + 1;
    chunks.push(Buffer.from([Number(id)]), packPage(values.slice(0, end)));
  }
  return [Buffer.concat(chunks), packPage(dictionary), codes, Buffer.from(extra)];
}
