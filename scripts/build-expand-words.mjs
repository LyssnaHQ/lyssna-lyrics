import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

// Both readers need only Rust's core library. The panel build omits the
// startup script reader and keeps its existing gzip format.
const dir = "crates/expand-words";
function compile(name, flags, exports) {
  const bytes = execFileSync("rustc", [
    dir + "/lib.rs", "--crate-type=cdylib", "--edition=2021", "--target=wasm32-unknown-unknown",
    "-Cpanic=abort", "-Cstrip=symbols", "-Clto=fat", "-Ccodegen-units=1", "-Copt-level=3",
    "-Ctarget-feature=+bulk-memory,+simd128", "-Clink-arg=-zstack-size=16384", ...flags, "-o", "-",
  ], { stdio: ["ignore", "pipe", "inherit"] });

  const decoder = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(decoder).length) throw new Error("Word decoder needs host imports");
  const api = new WebAssembly.Instance(decoder).exports;
  if (!(api.memory instanceof WebAssembly.Memory) || exports.some(key => typeof api[key] !== "function"))
    throw new Error("Missing decoder exports for " + name);
  writeFileSync(dir + "/" + name + ".wasm", bytes);
}

compile("expand-words", [], ["expand"]);
compile("entry", ["--cfg", "script"], ["prefix", "read"]);
