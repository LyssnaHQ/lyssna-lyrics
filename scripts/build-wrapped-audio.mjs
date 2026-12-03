import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const crate = "crates/wrapped-audio";
const target = "wasm32-unknown-unknown";
execFileSync("cargo", ["build", "--locked", "--manifest-path", `${crate}/Cargo.toml`, "--target", target, "--release"], {
  stdio: "inherit",
});
const bytes = readFileSync(`${crate}/target/${target}/release/wrapped_audio.wasm`);
const decoder = new WebAssembly.Module(bytes);
if (WebAssembly.Module.imports(decoder).length) throw new Error("Wrapped audio WASM needs host imports");
const exports = WebAssembly.Module.exports(decoder).map(item => item.name);
for (const name of ["memory", "prepare_input", "decode", "output_ptr"]) {
  if (!exports.includes(name)) throw new Error(`Missing Wrapped audio WASM export ${name}`);
}
writeFileSync(`${crate}/wrapped-audio.wasm`, bytes);
