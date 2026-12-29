import { readFileSync } from "node:fs";
import { entryLimit, expandNative, expandWords, pairPrefixes, regularLimit, tokenSlots, wordCode } from "../src/expand-words.ts";

const decoder = new WebAssembly.Module(readFileSync(new URL("../crates/expand-words/expand-words.wasm", import.meta.url)));

// Share common identifiers, operators and CSS name pieces across sections.
// Only match ASCII so escapes can preserve arbitrary UTF-8 bytes.
const scriptPattern = /var\(--|--|(?:function|let|var|new|throw|typeof|async|await|else|return) |void 0|(?:if|for|while)\(|\(\)=>|===|!==|=>|&&|\|\||\?\?|\?\.|\(\)|\.{3}|![01]|[a-z]+|[A-Z][a-z]*/g;

// Include neighboring punctuation when it consistently occurs with a
// name. This learns common selectors, declarations and property accesses
// while keeping a shared code for names that appear in many contexts.
function withPunctuation(source) {
  const counts = new Map();
  const count = name => counts.set(name, (counts.get(name) ?? 0) + 1);
  for (const match of source.matchAll(scriptPattern)) {
    const name = match[0];
    if (name.length < 2 || !/^[a-zA-Z]+$/.test(name)) continue;
    const before = source[match.index - 1];
    const after = source[match.index + name.length];
    count(name);
    const prefix = before === ".";
    const suffix = " :(-".includes(after);
    if (prefix) count(before + name);
    if (suffix) count(name + after);
    if (prefix && suffix) count(before + name + after);
  }

  // Leave rare words alone. Match longer tokens before their prefixes.
  const tokens = [];
  for (const [token, uses] of counts) {
    if (uses < 64) continue;
    const word = token.match(/[a-zA-Z]+/)[0];
    if (token !== word && uses >= counts.get(word) * 0.8) tokens.push(token);
  }
  if (!tokens.length) return scriptPattern;
  tokens.sort((a, b) => b.length - a.length);
  const choices = tokens.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(choices.join("|") + "|" + scriptPattern.source, "g");
}

// Keep equal-length names together and avoid locale-dependent ordering.
function compareNames(a, b) {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

function dictionary(source, limit, word) {
  const counts = new Map();
  for (const [value] of source.matchAll(word)) {
    if (value.length > 1 && value.length < 256)
      counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  // The wide entry dictionary can give the most frequent tokens one
  // byte, then rank the rest by the savings from a two-byte code.
  // Small panel dictionaries compress better using the average cost.
  const entries = [...counts];
  const savings = cost => ([a, n], [b, m]) => (b.length - cost) * m - (a.length - cost) * n;
  const wide = limit > regularLimit;
  entries.sort(wide ? (a, b) => b[1] - a[1] : savings(1.5));
  const prefixes = pairPrefixes(Math.min(entries.length, limit));
  const singles = entries.splice(0, Math.min(limit, tokenSlots - prefixes));
  if (wide) entries.sort(savings(2));
  const pairs = entries.slice(0, limit - singles.length);

  // Group similar names within each tier to compress the dictionary itself.
  const order = ([a], [b]) => compareNames(a, b);
  singles.sort(order);
  pairs.sort(order);
  const codes = new Map();
  for (const [name] of [...singles, ...pairs]) {
    const code = wordCode(codes.size, prefixes);
    codes.set(name, code < 256 ? String.fromCharCode(code) : String.fromCharCode(code >> 8, code & 255));
  }
  return codes;
}

// Work on bytes to retain the original UTF-8. Preserve compression block
// boundaries and allow an uncoded tail after the text.
export function packWords(sections, { end = sections.length, limit = entryLimit } = {}) {
  if (limit > entryLimit) throw new Error("Too many word codes");
  const input = sections.map(text => Buffer.from(text));
  const text = input.slice(0, end).map(chunk => chunk.toString("latin1"));
  const source = text.join("");
  const word = withPunctuation(source);
  const codes = dictionary(source, limit, word);
  const table = Buffer.from([...codes.keys()].map(name => String.fromCharCode(name.length) + name).join(""), "latin1");
  const body = text.map(section => Buffer.from(section
    .replace(/[\x00-\x1f\x80-\xff]/g, byte => "\0" + byte)
    .replace(word, name => codes.get(name) ?? name), "latin1"));

  // Output size, encoded end offset, then a count of length-prefixed words.
  const header = Buffer.alloc(10);
  const original = Buffer.concat(input);
  header.writeUInt32LE(original.length, 0);
  header.writeUInt32LE(header.length + table.length + body.reduce((size, chunk) => size + chunk.length, 0), 4);
  header.writeUInt16LE(codes.size, 8);
  const packed = [Buffer.concat([header, table]), ...body, ...input.slice(end)];
  const stream = Buffer.concat(packed);
  if (!original.equals(expandWords(stream)) || !original.equals(expandNative(decoder, stream)))
    throw new Error("Word compression changed the source");
  return packed;
}
