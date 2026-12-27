import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { build } from "vite";

execFileSync(process.execPath, ["node_modules/typescript/bin/tsc"], { stdio: "inherit" });
// TTML normalization uses the canonical names. Leave the multilingual
// header dictionary to Creator, where songSection reads the aliases.
const parts = JSON.parse(readFileSync("src/creator/song-part-names.packed.json", "utf8"));
const [result] = await build({
  define: { "import.meta.env.LYSSNA_SONG_PARTS": JSON.stringify(Object.keys(parts)) },
  build: {
    outDir: "dist/beatsaber",
    lib: { entry: "src/beatsaber-lyrics.ts", fileName: () => "lyssna-beatsaber-lyrics.mjs" },
  },
});
const [chunk] = result.output;
if (result.output.length !== 1 || chunk.type !== "chunk" || chunk.imports.length || chunk.dynamicImports.length)
  throw new Error("Beat Saber lyrics must build as one standalone module.");
