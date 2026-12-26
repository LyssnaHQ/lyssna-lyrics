import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { compressStyles } from "./scripts/compress-styles.mjs";

const source = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  plugins: [
    compressStyles(),
    {
      name: "lyssna-inline-wasm",
      load(id) {
        if (!id.endsWith(".wasm?gzip")) return;
        const bytes = readFileSync(id.slice(0, -"?gzip".length));
        const packed = gzipSync(bytes, { level: 9 }).toString("base64");
        return `export default "${packed}";`;
      },
    },
  ],
  resolve: {
    alias: [
      { find: /^react\/jsx-runtime$/, replacement: source("./src/host-jsx.ts") },
      { find: /^react$/, replacement: source("./src/host-react.ts") },
    ],
  },
  build: {
    target: "chrome120",
    // The plugin is the final module. Vite library mode otherwise keeps whitespace.
    rolldownOptions: { output: { minify: true, comments: false } },
    lib: { entry: "src/plugin.tsx", formats: ["es"], fileName: () => "plugin.mjs" },
  },
});
