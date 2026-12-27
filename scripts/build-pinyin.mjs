// Regenerate the checked-in table from the unpacked pinyin-converter 0.1.0
// crate. Its MIT notice lives under crates/lyric-romanize/licenses.
// Usage: node scripts/build-pinyin.mjs <path-to-unpacked-crate>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const source = process.argv[2];
if (!source) throw new Error("Expected the path to pinyin-converter-0.1.0");

// Match the sentence reader's precedence, including upstream patches.
const entries = new Map();
for (const name of ["chars", "patches/chars", "surnames", "words", "patches/words"]) {
  const text = readFileSync(join(source, "sources", name + ".txt"), "utf8");
  for (const line of text.split("\n")) {
    const separator = line.indexOf(":");
    if (separator < 0 || line.trimStart().startsWith("#")) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).replace(/(^|\s)#.*/, "").trim();
    if (!key || !value) continue;
    const word = key.startsWith("U+") ? String.fromCodePoint(parseInt(key.slice(2), 16)) : key;
    const readings = value.split(/\s+/);
    const count = [...word].length;
    if (count === 1) readings.length = 1;
    if (count !== readings.length) throw new Error("Expected one syllable per character in " + word);
    entries.set(word, readings);
  }
}

// Each 512-character page starts at a 32-bit file offset. A character
// record points to its default syllable and the words beginning there.
const pageSize = 512;
const directory = Buffer.alloc(4 * (0x110000 / pageSize));
const pages = new Map();
const syllables = new Map();
const groups = new Map();
let position = directory.length;
for (const [word, readings] of entries) {
  for (const reading of readings) {
    if (syllables.has(reading)) continue;
    syllables.set(reading, position);
    position += Buffer.byteLength(reading) + 1;
  }
  const [initial, ...rest] = word;
  const code = initial.codePointAt(0);
  const page = Math.floor(code / pageSize);
  if (!pages.has(page)) pages.set(page, Buffer.alloc(pageSize * 6));
  if (!rest.length) {
    pages.get(page).writeUInt16LE(syllables.get(readings[0]), (code % pageSize) * 6);
    continue;
  }

  // Preserve all word boundaries. Only store readings that differ from
  // the character defaults. Zero always means "use the default".
  const changes = [...word].map((c, i) => entries.get(c)?.[0] === readings[i] ? 0 : syllables.get(readings[i]));
  const width = changes.some(Boolean) ? changes.length : 0;
  const suffix = Buffer.from(rest.join(""));
  if (suffix.length > 255 || width > 255) throw new Error("Word too long for pinyin table");
  if (!groups.has(code)) groups.set(code, new Map());
  const bySize = groups.get(code);
  const key = suffix.length * 256 + width;
  if (!bySize.has(key)) bySize.set(key, []);
  bySize.get(key).push({ suffix, changes: width ? changes : undefined });
}

const parts = [directory, Buffer.from([...syllables.keys()].join("\0") + "\0")];
for (const [page, records] of pages) {
  directory.writeUInt32LE(position, page * 4);
  parts.push(records);
  position += records.length;
}

// Longest suffix first. Each block has fixed-width sorted UTF-8 keys
// followed by optional parallel rows of 16-bit syllable offsets.
for (const [code, bySize] of groups) {
  const records = pages.get(Math.floor(code / pageSize));
  records.writeUInt32LE(position, (code % pageSize) * 6 + 2);
  for (const [key, rows] of [...bySize].sort(([a], [b]) => b - a)) {
    const size = key >> 8;
    const width = key & 255;
    const block = Buffer.alloc(4 + rows.length * (size + width * 2));
    block[0] = size;
    block[1] = width;
    block.writeUInt16LE(rows.length, 2);
    let cursor = 4 + size * rows.length;
    rows.sort((a, b) => a.suffix.compare(b.suffix));
    for (const [index, row] of rows.entries()) {
      row.suffix.copy(block, 4 + index * size);
      if (row.changes) {
        for (const offset of row.changes) cursor = block.writeUInt16LE(offset, cursor);
      }
    }
    parts.push(block);
    position += block.length;
  }
  parts.push(Buffer.alloc(1));
  position++;
}
const table = Buffer.concat(parts);
if (position !== table.length) throw new Error("Unexpected pinyin table length");
writeFileSync("crates/lyric-romanize/pinyin.bin", table);
console.log(`Built ${entries.size} entries with ${syllables.size} syllables in ${table.length} bytes`);
