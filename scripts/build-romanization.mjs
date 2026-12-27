import { buildRomanization } from "./romanization-module.mjs";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { packFile } from "./pack-asset.mjs";

const { module } = buildRomanization();
const gzip = packFile(module, 128 * 1024);
const sha256 = createHash("sha256").update(gzip).digest("hex");
const path = `assets/romanization/lyric-romanize-${sha256.slice(0, 12)}.wasm.gz`;
mkdirSync("assets/romanization", { recursive: true });
writeFileSync(path, gzip);
writeFileSync("src/lyssna/romanization-asset.json", JSON.stringify({ path, sha256 }, null, 2) + "\n");
console.log(`Built ${path} (${gzip.length} bytes)`);
