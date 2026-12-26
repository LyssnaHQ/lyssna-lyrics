import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { inlineAssets } from "./scripts/inline-assets.mjs";
import { compressText } from "./scripts/compress-text.mjs";

const source = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  plugins: [compressText(), inlineAssets()],
  resolve: {
    alias: [
      { find: /^lucide-react$/, replacement: source("./src/icons.ts") },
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
