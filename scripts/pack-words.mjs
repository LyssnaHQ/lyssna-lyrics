import { readFileSync } from "node:fs";
import { entryLimit, expandWords, pairPrefixes, tokenSlots, wordCode } from "../src/expand-words.ts";

// Use the same compiled reader for every script and panel in this build.
export const wordDecoder = new WebAssembly.Module(readFileSync(new URL("../crates/expand-words/entry.wasm", import.meta.url)));

// Share common identifiers, operators and CSS name pieces across sections.
// Only match ASCII so escapes can preserve arbitrary UTF-8 bytes.
const scriptPattern = /var\(--|--|(?:function|let|var|new|throw|typeof|async|await|else|return) |void 0|(?:if|for|while)\(|\(\)=>|===|!==|=>|&&|\|\||\?\?|\?\.|\(\)|\.{3}|![01]|[a-z]+|[A-Z][a-z]*/g;

// Keep equal-length names together and avoid locale-dependent ordering.
function compareNames(a, b) {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

// Record token positions while counting. The output pass only needs
// literal spans and a reference to the token's final code.
function collectWords(text) {
  const index = new Map();
  const words = [];
  const positions = text.map(section => {
    // Two indexes per token. Every eligible token spans at least two bytes.
    const list = new Uint32Array(section.length);
    let size = 0;
    for (let match; (match = scriptPattern.exec(section));) {
      const name = match[0];
      if (name.length < 2 || name.length > 255) continue;
      let id = index.get(name);
      if (id === undefined) {
        id = words.length;
        words.push({ name, uses: 0, code: 0 });
        index.set(name, id);
      }
      words[id].uses++;
      list[size++] = match.index;
      list[size++] = id;
    }
    return list.subarray(0, size);
  });
  return { words, positions };
}

// Give the most frequent tokens a short code, then rank the rest by
// the bytes saved with two-byte codes.
function assignCodes(words, limit) {
  const entries = words.slice().sort((a, b) => b.uses - a.uses);
  const prefixes = pairPrefixes(Math.min(entries.length, limit));
  const singles = entries.splice(0, Math.min(limit, tokenSlots - prefixes));
  entries.sort((a, b) => (b.name.length - 2) * b.uses - (a.name.length - 2) * a.uses);
  const pairs = entries.slice(0, limit - singles.length);

  // Group similar names within each tier to compress the dictionary itself.
  const order = (a, b) => compareNames(a.name, b.name);
  singles.sort(order);
  pairs.sort(order);
  const selected = [...singles, ...pairs];
  for (const [i, row] of selected.entries()) row.code = wordCode(i, prefixes);
  return selected;
}

function encode(section, words, positions) {
  // Tokens never grow. Only a literal outside 32..127 may need a second byte.
  const output = Buffer.allocUnsafe(section.length * 2);
  let start = 0, size = 0;
  function copyLiterals(stop) {
    while (start < stop) {
      const byte = section.charCodeAt(start++);
      if (byte < 32 || byte >= 128) output[size++] = 0;
      output[size++] = byte;
    }
  }
  for (let i = 0; i < positions.length; i += 2) {
    const { name, code } = words[positions[i + 1]];
    if (!code) continue;
    copyLiterals(positions[i]);
    if (code >= 256) output[size++] = code >> 8;
    output[size++] = code & 255;
    start += name.length;
  }
  copyLiterals(section.length);
  return output.subarray(0, size);
}

// Match byte offsets so a section can contain arbitrary UTF-8.
export function packWords(sections, { limit = entryLimit } = {}) {
  if (limit > entryLimit) throw new Error("Too many word codes");
  const input = sections.map(chunk => Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const text = input.map(chunk => chunk.toString("latin1"));
  const { words, positions } = collectWords(text);
  const selected = assignCodes(words, limit);
  const table = Buffer.from(selected.map(({ name }) => String.fromCharCode(name.length) + name).join(""), "latin1");
  const body = text.map((section, i) => encode(section, words, positions[i]));

  // Output size, encoded end offset, then a count of length-prefixed words.
  const header = Buffer.alloc(10);
  const original = Buffer.concat(input);
  header.writeUInt32LE(original.length, 0);
  header.writeUInt32LE(header.length + table.length + body.reduce((size, chunk) => size + chunk.length, 0), 4);
  header.writeUInt16LE(selected.length, 8);
  const packed = [Buffer.concat([header, table]), ...body];
  const stream = Buffer.concat(packed);
  if (!original.equals(expandWords(stream)))
    throw new Error("Word compression changed the source");
  return packed;
}
