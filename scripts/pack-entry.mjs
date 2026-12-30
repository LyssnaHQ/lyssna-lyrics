import { entryLimit, expandSection } from "../src/expand-words.ts";
import { nativeScript, scriptBytes } from "../src/script-stream.ts";
import { bundleScript } from "./inline-assets.mjs";
import { splitEntry } from "./split-entry.mjs";
import { packScript } from "./pack-script.mjs";
import { packWords, wordDecoder } from "./pack-words.mjs";

// Compare each import before the next call reuses the native output.
// Also check that reading all sections at once matches the source.
function verify(source, modules, parts, dictionary) {
  const original = Buffer.concat(modules);
  const { read: native } = nativeScript(wordDecoder, source, original.length, dictionary);
  const fallback = scriptBytes(source, dictionary);
  let start = 0, from = 0;
  for (const [stop, end] of parts) {
    const expected = original.subarray(start, stop);
    const size = stop - start;
    if (!expected.equals(native(from, end, size)) || !expected.equals(expandSection(fallback(end), from, end, size)))
      throw new Error("Packed entry changed at byte " + start);
    start = stop;
    from = end;
  }
  const { read } = nativeScript(wordDecoder, source, original.length, dictionary);
  if (!original.equals(read(0, from, original.length))) throw new Error("Combined entry changed");
}

// Keep the getter valid even if the source fast path is unavailable.
// Only emit unescaped literals for the ASCII payloads.
function literal(value) {
  if (/[\\'\r\n]/.test(value)) throw new Error("Unexpected escape in entry data");
  return "()=>'" + value + "'";
}

// Scripts and panels share one vocabulary, but have separate match histories.
// Only the startup stream stores the vocabulary. It can be decoded on its own.
function packSections(chunks, words, dictionary, reuse) {
  let end = 0, packed = dictionary.length;
  const parts = chunks.map((chunk, i) => [end += chunk.length, packed += words[i].length]);
  if (!reuse) {
    // Standalone expansion of the startup stream must stop at the table.
    dictionary.writeUInt32LE(end, 0);
    dictionary.writeUInt32LE(packed, 4);
  }
  const stream = packScript(Buffer.concat([dictionary, ...words]), reuse ? dictionary.length : 0);
  verify(stream, chunks, parts, reuse ? dictionary : undefined);
  function section(index) {
    const stop = parts[index][1];
    return [stop - words[index].length, stop, chunks[index].length];
  }
  return { stream, parts, section };
}

// Each cached panel needs its own dictionary so a startup change cannot
// invalidate the download. The first four bytes give the output size.
// The script stream itself already includes the length of its word data.
export function packDownload(body) {
  // A panel must pay for its entire vocabulary on its own.
  const limit = Math.min(entryLimit, Math.ceil(body.length / 448));
  const [dictionary, words] = packWords([body], { limit });
  const { stream } = packSections([body], [words], dictionary, false);
  return Buffer.concat([dictionary.subarray(0, 4), stream]);
}

export async function packEntry(context, { data, embedded, source }, bindings, table, split) {
  if (!table.bytes || !source.includes(table.name)) throw new Error("Missing entry asset table");
  const names = [...data.map(([name]) => name), table.name];
  const prefix = "const [" + names.join(",") + "]=";
  const assets = JSON.stringify(data.map(([, value]) => value));
  const header = prefix + "globalThis[import.meta.url];";
  const [loader, parts] = await Promise.all([
    bundleScript("src/packed-entry.ts", "es", {
      "import.meta.env.LYSSNA_PRIVATE_PANELS": JSON.stringify(split),
    }),
    splitEntry(context, source, names, header, bindings),
  ]);
  const scripts = parts.map(script => Buffer.from(script));
  // Start compiling all modules before decoding the text table. Keep
  // its byte range separate so it never becomes part of a script.
  const chunks = [...scripts, table.bytes];
  // Keep settings and build selection immediately available, with
  // smaller panels next to minimize the history needed on first open.
  const panels = embedded.slice()
    .sort((a, b) => Number(b.settings) - Number(a.settings) || a.bytes.length - b.bytes.length)
    .map(panel => panel.bytes);
  const [dictionary, ...words] = packWords([...chunks, ...panels]);
  const startup = packSections(chunks, words.slice(0, chunks.length), dictionary, false);
  const lazy = packSections(panels, words.slice(chunks.length), dictionary, true);
  const fields = {
    __LYSSNA_DICTIONARY__: String(dictionary.length),
    __LYSSNA_PANELS__: JSON.stringify(embedded.map(panel => lazy.section(panels.indexOf(panel.bytes)))),
    __LYSSNA_PANEL_SCRIPT__: literal(lazy.stream.toString("base64")),
    __LYSSNA_TABLE__: JSON.stringify(startup.section(scripts.length)),
    __LYSSNA_SCRIPT__: literal(startup.stream.toString("base64")),
    __LYSSNA_BINDINGS__: JSON.stringify(prefix),
    __LYSSNA_ASSETS__: literal(assets),
    __LYSSNA_PARTS__: JSON.stringify(startup.parts.slice(0, scripts.length)),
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
