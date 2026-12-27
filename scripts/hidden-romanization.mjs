import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { buildRomanization } from "./romanization-module.mjs";
import { packFile } from "./pack-asset.mjs";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// Keep a private build's smaller mirror independent of the published
// manifest. Neither the cache nor the bundle needs the private key.
export function hiddenRomanization(output, mode) {
  const folder = join(output, "romanization");
  if (mode === "split") {
    // The worker uses these indices for its first guess and for retries
    // requested by the module. Cargo reuses unchanged release artifacts.
    return ["base", "chinese", "japanese"].map(dictionary => {
      const raw = buildRomanization(dictionary);
      return packEngine(folder, digest(raw), raw);
    });
  }
  if (mode !== "1") return [];

  const asset = JSON.parse(readFileSync("src/lyssna/romanization-asset.json", "utf8"));
  const original = readFileSync(asset.path);
  if (digest(original) !== asset.sha256) throw new Error("Unexpected romanization asset");
  const engine = packEngine(folder, asset.sha256, gunzipSync(original));
  return engine.bytes.length < original.length ? [engine] : [];
}

function packEngine(folder, key, raw) {
  const cache = join(folder, key + ".gz");
  let bytes;
  if (existsSync(cache)) {
    try {
      const cached = readFileSync(cache);
      if (gunzipSync(cached, { maxOutputLength: raw.length }).equals(raw)) bytes = cached;
    } catch { /* Regenerate an incomplete cache entry. */ }
  }
  if (!bytes) {
    bytes = packFile(raw, 128 * 1024);
    mkdirSync(folder, { recursive: true });
    writeFileSync(cache, bytes);
  }
  const sha256 = digest(bytes);
  return { bytes, sha256, filename: "lyric-romanize-" + sha256.slice(0, 12) + ".wasm.gz" };
}
