import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { packFile } from "./pack-asset.mjs";
import { build } from "vite";

// Keep previous files available for installed releases.
const [result] = await build({
  build: {
    write: false,
    lib: { entry: "src/seasonal-effects.tsx" },
  },
});
const [chunk] = result.output;
if (result.output.length !== 1 || chunk.type !== "chunk" || chunk.imports.length || chunk.dynamicImports.length)
  throw new Error("Seasonal effects must build as one standalone module.");
const bytes = packFile(chunk.code, 10 * 1024);
const hash = createHash("sha256").update(bytes).digest();
const path = `assets/events/effects-${hash.toString("hex").slice(0, 16)}.mjs.gz`;
const integrity = "sha256-" + hash.toString("base64");
mkdirSync("assets/events", { recursive: true });
writeFileSync(path, bytes);
writeFileSync("src/seasonal-asset.json", JSON.stringify({ path, integrity }, null, 2) + "\n");
console.log(`Built ${path} (${bytes.length} bytes)`);
