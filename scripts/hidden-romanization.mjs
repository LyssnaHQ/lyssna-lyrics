import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { packFile } from "./pack-asset.mjs";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// Keep a private build's smaller mirror independent of the published
// manifest. Neither the cache nor the bundle needs the private key.
export function hiddenRomanization(output) {
  const asset = JSON.parse(readFileSync("src/lyssna/romanization-asset.json", "utf8"));
  const original = readFileSync(asset.path);
  if (digest(original) !== asset.sha256) throw new Error("Unexpected romanization asset");
  const raw = gunzipSync(original);
  const folder = join(output, "romanization");
  const cache = join(folder, asset.sha256 + ".gz");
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
  if (bytes.length >= original.length) return;
  const sha256 = digest(bytes);
  return { bytes, sha256, filename: "lyric-romanize-" + sha256.slice(0, 12) + ".wasm.gz" };
}
