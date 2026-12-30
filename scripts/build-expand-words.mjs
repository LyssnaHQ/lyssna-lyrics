import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

// One reader handles startup, embedded modules and cached panels.
const dir = "crates/expand-words";
const bytes = execFileSync("rustc", [
  dir + "/lib.rs", "--crate-type=cdylib", "--edition=2021", "--target=wasm32-unknown-unknown",
  "-Cpanic=abort", "-Cstrip=symbols", "-Clto=fat", "-Ccodegen-units=1", "-Copt-level=3",
  "-Ctarget-feature=+bulk-memory,+simd128", "-Clink-arg=-zstack-size=16384", "-o", "-",
], { stdio: ["ignore", "pipe", "inherit"] });

const decoder = new WebAssembly.Module(bytes);
if (WebAssembly.Module.imports(decoder).length) throw new Error("Word decoder needs host imports");
const api = new WebAssembly.Instance(decoder).exports;
if (!(api.memory instanceof WebAssembly.Memory) || typeof api.read !== "function")
  throw new Error("Missing decoder exports");
writeFileSync(dir + "/entry.wasm", bytes);
