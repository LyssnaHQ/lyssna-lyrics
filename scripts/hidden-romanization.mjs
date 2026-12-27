import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { constants, gunzipSync, inflateRawSync } from "node:zlib";
import { buildRomanization } from "./romanization-module.mjs";
import { packFile, packFragment } from "./pack-asset.mjs";
import { splitDictionary } from "./split-dictionary.mjs";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const blockSize = 128 * 1024;

function asset(bytes, extension) {
  const sha256 = digest(bytes);
  return { bytes, sha256, filename: "lyric-romanize-" + sha256.slice(0, 12) + extension };
}

// Neither the build cache nor the bundle needs the private key.
export function hiddenRomanization(output, mode) {
  const specs = [], files = [];
  if (mode !== "split" && mode !== "1") return { specs, files };
  const folder = join(output, "romanization");
  mkdirSync(folder, { recursive: true });
  function add(bytes, extension) {
    const entry = asset(bytes, extension);
    files.push(entry);
    return entry.sha256;
  }
  if (mode === "split") {
    // Indices match the worker's first guess and WASM dictionary requests.
    for (const name of ["base", "chinese", "japanese"]) {
      const { module, tables } = buildRomanization(name);
      if (!tables.length) {
        specs.push(add(cached(folder, module), ".wasm.gz"));
        continue;
      }
      const pack = input => input.length < 8192
        ? packFragment(input, blockSize)
        : cached(folder, input, true);
      const { body, data, sizes } = splitDictionary(module, tables, pack);
      specs.push([add(body, ".bin"), add(data, ".bin"), ...sizes]);
    }
  } else {
    const pin = JSON.parse(readFileSync("src/lyssna/romanization-asset.json", "utf8"));
    const original = readFileSync(pin.path);
    if (digest(original) !== pin.sha256) throw new Error("Unexpected romanization asset");
    const packed = cached(folder, gunzipSync(original), false, pin.sha256);
    if (packed.length < original.length) specs.push(add(packed, ".wasm.gz"));
  }
  return { specs, files };
}

function cached(folder, input, fragment = false, key = digest(input)) {
  const cache = join(folder, key + (fragment ? ".part" : ".gz"));
  if (existsSync(cache)) {
    try {
      const bytes = readFileSync(cache);
      // Z_SYNC_FLUSH accepts incomplete input, even a truncated flush marker.
      if (fragment && bytes.readUInt32BE(bytes.length - 4) !== 0xffff) throw new Error("Missing full flush");
      const options = { maxOutputLength: input.length };
      const raw = fragment
        ? inflateRawSync(bytes, { ...options, finishFlush: constants.Z_SYNC_FLUSH })
        : gunzipSync(bytes, options);
      if (raw.equals(input)) return bytes;
    } catch { /* Regenerate an incomplete cache entry. */ }
  }
  const bytes = fragment ? packFragment(input, blockSize) : packFile(input, blockSize);
  writeFileSync(cache, bytes);
  return bytes;
}
