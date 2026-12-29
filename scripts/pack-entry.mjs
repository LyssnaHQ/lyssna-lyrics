import { readFileSync } from "node:fs";
import { entryLimit, expandWords } from "../src/expand-words.ts";
import { nativeScript, scriptBytes } from "../src/script-stream.ts";
import { bundleScript } from "./inline-assets.mjs";
import { splitEntry } from "./split-entry.mjs";
import { packScript } from "./pack-script.mjs";
import { packWords } from "./pack-words.mjs";

const decoder = new WebAssembly.Module(readFileSync(new URL("../crates/expand-words/entry.wasm", import.meta.url)));

// Compare each import before the next call reuses the native output.
// Also check that reading all sections at once matches the source.
function verify(source, modules, parts) {
  const original = Buffer.concat(modules);
  const native = nativeScript(decoder, source, original.length);
  const fallback = scriptBytes(source);
  let start = 0, from = 0;
  for (const [stop, end] of parts) {
    const expected = original.subarray(start, stop);
    const size = stop - start;
    if (!expected.equals(native(from, end, size)) || !expected.equals(expandWords(fallback(end), { from, end, size })))
      throw new Error("Packed entry changed at byte " + start);
    start = stop;
    from = end;
  }
  const read = nativeScript(decoder, source, original.length);
  if (!original.equals(read(0, from, original.length))) throw new Error("Combined entry changed");
}

// Keep the getter valid even if the source fast path is unavailable.
// Only emit unescaped literals for the two ASCII payloads.
function literal(value) {
  if (/[\\'\r\n]/.test(value)) throw new Error("Unexpected escape in entry data");
  return "()=>'" + value + "'";
}

export async function packEntry(context, { data, source }, bindings, table) {
  if (!table.bytes || !source.includes(table.name)) throw new Error("Missing entry asset table");
  const names = [...data.map(([name]) => name), table.name];
  const prefix = "const [" + names.join(",") + "]=";
  const assets = JSON.stringify(data.map(([, value]) => value));
  const header = prefix + "globalThis[import.meta.url];";
  const [loader, parts] = await Promise.all([
    bundleScript("src/packed-entry.ts"),
    splitEntry(context, source, names, header, bindings),
  ]);
  const scripts = parts.map(part => Buffer.from(part.script));
  // Start compiling all modules before decoding the text table. Keep
  // its byte range separate so it never becomes part of a script.
  const chunks = [...scripts, table.bytes];
  const words = packWords(chunks, { script: true, limit: entryLimit });
  const stream = packScript(Buffer.concat(words));
  let end = 0, packedEnd = words[0].length;
  const layout = parts.map(({ imports }, i) => {
    end += scripts[i].length;
    packedEnd += words[i + 1].length;
    return [end, packedEnd, ...imports];
  });
  const tableEnd = packedEnd + words.at(-1).length;
  verify(stream, chunks, [...layout, [end + table.bytes.length, tableEnd]]);
  const fields = {
    __LYSSNA_TABLE__: JSON.stringify([packedEnd, tableEnd, table.bytes.length]),
    __LYSSNA_SCRIPT__: literal(stream.toString("base64")),
    __LYSSNA_BINDINGS__: JSON.stringify(prefix),
    __LYSSNA_ASSETS__: literal(assets),
    __LYSSNA_PARTS__: JSON.stringify(layout),
    __LYSSNA_START__: JSON.stringify(bindings.start),
  };

  const code = loader.replace(/__LYSSNA_\w+__/g, key => {
    if (!Object.hasOwn(fields, key)) throw new Error("Unexpected entry field " + key);
    const value = fields[key];
    delete fields[key];
    return value;
  });
  if (Object.keys(fields).length) throw new Error("Missing entry fields " + Object.keys(fields));
  context.parse(code);
  return code;
}
