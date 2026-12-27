import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { build } from "vite";

execFileSync(process.execPath, ["node_modules/typescript/bin/tsc"], { stdio: "inherit" });
// TTML normalization uses the canonical names. Leave the multilingual
// header dictionary to Creator, where songSection reads the aliases.
const parts = JSON.parse(readFileSync("src/creator/song-part-names.packed.json", "utf8"));
await build({
  define: { "import.meta.env.LYSSNA_SONG_PARTS": JSON.stringify(Object.keys(parts)) },
  build: {
    outDir: "dist/beatsaber",
    lib: { entry: "src/beatsaber-lyrics.ts", fileName: () => "lyssna-beatsaber-lyrics.mjs" },
  },
});
