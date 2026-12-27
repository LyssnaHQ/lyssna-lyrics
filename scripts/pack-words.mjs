import { expandWords } from "../src/expand-words.ts";

// Short codes let repeated identifiers span more of DEFLATE's 32 KiB
// window. Split camelCase and CSS names so their pieces can be shared.
const word = /[a-z]+|[A-Z][a-z]*/g;

function dictionary(source, limit) {
  const scores = new Map();
  for (const [value] of source.matchAll(word)) {
    if (value.length > 1 && value.length < 256)
      scores.set(value, (scores.get(value) ?? 0) + value.length - 1);
  }
  const entries = [...scores].sort((a, b) => b[1] - a[1]).slice(0, limit);
  const codes = new Map();
  for (const [name] of entries) {
    const i = codes.size;
    codes.set(name, i < 128 ? String.fromCharCode(128 + i)
      : String.fromCharCode(1 + ((i - 128) >> 8), (i - 128) & 255));
  }
  return codes;
}

// Work on bytes to retain the original UTF-8. Preserve compression block
// boundaries and allow an uncoded tail after the text.
export function packWords(sections, { end = sections.length, limit = 640 } = {}) {
  // 128 single-byte codes followed by two groups of 256 extended codes.
  if (limit > 640) throw new Error("Too many word codes");
  const input = sections.map(text => Buffer.from(text));
  const text = input.slice(0, end).map(chunk => chunk.toString("latin1"));
  const codes = dictionary(text.join(""), limit);
  const table = Buffer.from([...codes.keys()].map(name => String.fromCharCode(name.length) + name).join(""), "latin1");
  const body = text.map(section => Buffer.from(section
    .replace(/[\x00-\x02\x80-\xff]/g, byte => "\0" + byte)
    .replace(word, name => codes.get(name) ?? name), "latin1"));

  // Output size, encoded end offset, then a count of length-prefixed words.
  const header = Buffer.alloc(10);
  const original = Buffer.concat(input);
  header.writeUInt32LE(original.length, 0);
  header.writeUInt32LE(header.length + table.length + body.reduce((size, chunk) => size + chunk.length, 0), 4);
  header.writeUInt16LE(codes.size, 8);
  const packed = [Buffer.concat([header, table]), ...body, ...input.slice(end)];
  if (!original.equals(expandWords(Buffer.concat(packed))))
    throw new Error("Word compression changed the source");
  return packed;
}
