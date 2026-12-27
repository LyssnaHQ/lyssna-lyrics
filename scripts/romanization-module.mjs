import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Use Cargo's actual output folder. Release configurations may have
// different target layouts, and stale directories may contain older data.
function japaneseTables(messages) {
  const output = messages.trim().split(/\r?\n/).map(line => JSON.parse(line))
    .find(item => item.reason === "build-script-executed" && item.out_dir && existsSync(join(item.out_dir, "kana.bin")));
  if (!output?.out_dir) throw new Error("Missing IPADIC build output");
  const names = [
    "counts.bin", "contexts.bin", "costs.bin", "blocks.bin", "kana.bin",
    "lindera-ipadic/dict.trie", "lindera-ipadic/matrix.mtx",
    "lindera-ipadic/char_def.bin", "lindera-ipadic/unk.bin",
  ];
  return names.map(name => readFileSync(join(output.out_dir, name)));
}

export function buildRomanization(dictionary = "full") {
  const flags = dictionary === "full" ? [] : ["--no-default-features"];
  if (dictionary === "chinese" || dictionary === "japanese") flags.push("--features", dictionary);
  const crate = "crates/lyric-romanize";
  const target = "wasm32-unknown-unknown";
  const ipadic = dictionary === "japanese";
  if (ipadic) flags.push("--message-format=json-render-diagnostics");
  const messages = execFileSync("cargo", ["build", "--locked", "--manifest-path", `${crate}/Cargo.toml`, "--target", target, "--release", ...flags], {
    encoding: "utf8",
    stdio: ["ignore", ipadic ? "pipe" : "inherit", "inherit"],
    maxBuffer: 8 * 1024 * 1024,
  });
  const module = readFileSync(`${crate}/target/${target}/release/lyric_romanize.wasm`);
  const engine = new WebAssembly.Module(module);
  if (WebAssembly.Module.imports(engine).length) throw new Error("Romanization WASM needs host imports");
  const exports = WebAssembly.Module.exports(engine);
  for (const name of ["memory", "prepare_input", "romanize", "output_ptr"]) {
    if (!exports.some((item) => item.name === name)) throw new Error(`Missing romanization WASM export ${name}`);
  }
  const tables = ipadic ? japaneseTables(messages)
    : dictionary === "chinese" ? [readFileSync(join(crate, "pinyin.bin"))] : [];
  return { module, tables };
}
