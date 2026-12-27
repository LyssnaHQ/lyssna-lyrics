import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export function buildRomanization(dictionary = "full") {
  const flags = dictionary === "full" ? [] : ["--no-default-features"];
  if (dictionary === "chinese" || dictionary === "japanese") flags.push("--features", dictionary);
  const crate = "crates/lyric-romanize";
  const target = "wasm32-unknown-unknown";
  execFileSync("cargo", ["build", "--locked", "--manifest-path", `${crate}/Cargo.toml`, "--target", target, "--release", ...flags], {
    stdio: "inherit",
  });
  const module = readFileSync(`${crate}/target/${target}/release/lyric_romanize.wasm`);
  const engine = new WebAssembly.Module(module);
  if (WebAssembly.Module.imports(engine).length) throw new Error("Romanization WASM needs host imports");
  const exports = WebAssembly.Module.exports(engine);
  for (const name of ["memory", "prepare_input", "romanize", "output_ptr"]) {
    if (!exports.some((item) => item.name === name)) throw new Error(`Missing romanization WASM export ${name}`);
  }
  return module;
}
