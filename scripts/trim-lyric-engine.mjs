// Offline maintenance only. Install binaryen@123.0.0 in a temporary folder.
// node scripts/trim-lyric-engine.mjs full.wasm <temp>/node_modules/binaryen/index.js
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const [, , source, binaryen] = process.argv;
if (!source || !binaryen) throw new Error("Expected a full lyric engine and a path to Binaryen's index.js");
const { default: binary } = await import(pathToFileURL(binaryen).href);
const input = await readFile(source);
const keep = new Set([
  "glideScroll", "lineBlur", "tuneMotion", "stepScroll",
  "spawnBody", "staticLayout", "stepBodies",
  "memory", "__wbindgen_export", "__wbindgen_export3", "__wbindgen_add_to_stack_pointer",
]);

const engine = binary.readBinary(input);
const features = binary.Features;
engine.setFeatures(features.MutableGlobals | features.NontrappingFPToInt |
  features.BulkMemory | features.BulkMemoryOpt | features.SignExt);
for (const { name } of WebAssembly.Module.exports(new WebAssembly.Module(input))) {
  if (!keep.has(name)) engine.removeExport(name);
}
engine.runPasses(["remove-unused-module-elements", "vacuum", "remove-unused-module-elements"]);
binary.setOptimizeLevel(3);
binary.setShrinkLevel(0);
engine.optimize();
if (!engine.validate()) throw new Error("Optimized engine failed validation");
const bytes = engine.emitBinary();
engine.dispose();

// The wrapper depends on this specific wasm-bindgen interface.
const module = new WebAssembly.Module(bytes);
for (const { name } of WebAssembly.Module.exports(module)) keep.delete(name);
if (keep.size) throw new Error("Missing engine exports " + [...keep].join(", "));
for (const { module: path, name } of WebAssembly.Module.imports(module)) {
  if (path !== "./lyric_engine_bg.js" || name !== "__wbindgen_generic_0000000000000001")
    throw new Error("Update the engine bindings for " + name);
}
await writeFile(new URL("../src/lyssna/lyric-engine/lyric_engine.wasm", import.meta.url), bytes);
