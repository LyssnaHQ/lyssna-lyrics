import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

// This decoder needs only Rust's core library. Rebuild the checked-in
// artifact with the wasm32-unknown-unknown target when the format changes.
const dir = "crates/expand-words";
const bytes = execFileSync("rustc", [
  dir + "/lib.rs", "--crate-type=cdylib", "--edition=2021", "--target=wasm32-unknown-unknown",
  "-Cpanic=abort", "-Cstrip=symbols", "-Clto=fat", "-Ccodegen-units=1", "-Copt-level=3",
  "-Ctarget-feature=+bulk-memory,+simd128", "-Clink-arg=-zstack-size=8192", "-o", "-",
], { stdio: ["ignore", "pipe", "inherit"] });

const decoder = new WebAssembly.Module(bytes);
if (WebAssembly.Module.imports(decoder).length) throw new Error("Word decoder needs host imports");
const { memory, expand } = new WebAssembly.Instance(decoder).exports;
if (!(memory instanceof WebAssembly.Memory) || typeof expand !== "function")
  throw new Error("Missing word decoder exports");
writeFileSync(dir + "/expand-words.wasm", bytes);
