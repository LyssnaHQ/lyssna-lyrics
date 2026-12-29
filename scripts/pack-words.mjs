import { readFileSync } from "node:fs";
import { entryLimit, expandNative, expandWords, pairPrefixes, regularLimit, tokenSlots, wordCode } from "../src/expand-words.ts";

const decoder = new WebAssembly.Module(readFileSync(new URL("../crates/expand-words/expand-words.wasm", import.meta.url)));

// Short codes let repeated identifiers span more of DEFLATE's 32 KiB
// window. Share camelCase and CSS name pieces, and match RGB digits
// together so colors can share one code even at different opacities.
const wordPattern = /#[0-9a-f]{6}|#[0-9a-f]{3}|var\(--|--|[a-z]+|[A-Z][a-z]*/g;
// Minified panels repeat operators and short keywords too. All tokens
// are literal ASCII sequences, so they use the same byte decoder as CSS.
const scriptPattern = /var\(--|--|(?:function|let|var|new|throw|typeof|async|await|else|return) |void 0|(?:if|for|while)\(|\(\)=>|===|!==|=>|&&|\|\||\?\?|\?\.|\(\)|\.{3}|![01]|[a-z]+|[A-Z][a-z]*/g;

// Include neighboring punctuation when it consistently occurs with a
// name. This learns common selectors, declarations and property accesses
// while keeping a shared code for names that appear in many contexts.
function withPunctuation(source, script) {
  const pattern = script ? scriptPattern : wordPattern;
  const prefixes = script ? "." : ".:![# ";
  const suffixes = script ? " :(-" : ":-( .";
  const counts = new Map();
  const count = name => counts.set(name, (counts.get(name) ?? 0) + 1);
  for (const match of source.matchAll(pattern)) {
    const name = match[0];
    if (name.length < 2 || !/^[a-zA-Z]+$/.test(name)) continue;
    const before = source[match.index - 1];
    const after = source[match.index + name.length];
    count(name);
    const prefix = prefixes.includes(before);
    const suffix = suffixes.includes(after);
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
  if (!tokens.length) return pattern;
  tokens.sort((a, b) => b.length - a.length);
  const choices = tokens.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(choices.join("|") + "|" + pattern.source, "g");
}

// Keep equal-length names together and avoid locale-dependent ordering.
function compareNames(a, b) {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

function dictionary(source, limit, word, script) {
  const counts = new Map();
  for (const [value] of source.matchAll(word)) {
    if (value.length > 1 && value.length < 256)
      counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  // Promoting a word from two bytes to one saves a byte on each use.
  // Favor the most frequent tokens in styles. Scripts compress better
  // when both tiers rank by bytes saved at the average code length.
  const entries = [...counts];
  const savings = cost => ([a, n], [b, m]) => (b.length - cost) * m - (a.length - cost) * n;
  entries.sort(script ? savings(1.5) : (a, b) => b[1] - a[1]);
  const prefixes = pairPrefixes(Math.min(entries.length, limit));
  const singles = entries.splice(0, Math.min(limit, tokenSlots - prefixes));
  if (!script) entries.sort(savings(2));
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
export function packWords(sections, { end = sections.length, limit = regularLimit, script = false } = {}) {
  if (limit > entryLimit) throw new Error("Too many word codes");
  const input = sections.map(text => Buffer.from(text));
  const text = input.slice(0, end).map(chunk => chunk.toString("latin1"));
  const source = text.join("");
  const word = withPunctuation(source, script);
  const codes = dictionary(source, limit, word, script);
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
