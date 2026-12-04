import { execFileSync } from "node:child_process";
import { build } from "vite";

execFileSync(process.execPath, ["node_modules/typescript/bin/tsc"], { stdio: "inherit" });
await build({
  build: {
    outDir: "dist/beatsaber",
    lib: { entry: "src/beatsaber-lyrics.ts", fileName: () => "lyssna-beatsaber-lyrics.mjs" },
  },
});
