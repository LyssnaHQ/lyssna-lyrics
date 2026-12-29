import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { inlinePanels } from "./scripts/inline-panels.mjs";
import { inlineAssets } from "./scripts/inline-assets.mjs";
import { shareElements } from "./scripts/share-elements.mjs";
import { shareBuiltins } from "./scripts/share-builtins.mjs";
import { compressText } from "./scripts/compress-text.mjs";

const source = (file: string) => fileURLToPath(new URL(file, import.meta.url));

const text = compressText();

export default defineConfig({
  plugins: [text, inlineAssets(), shareBuiltins(), shareElements(), inlinePanels(text.api)],
  // Spotify exposes React.createElement and Fragment directly. Restrict
  // the injected import to JSX so standalone workers stay independent.
  oxc: {
    include: /\.tsx$/,
    jsx: { runtime: "classic", pragma: "hostElement", pragmaFrag: "hostFragment" },
    jsxInject: 'import { createElement as hostElement, Fragment as hostFragment } from "react"',
  },
  resolve: {
    alias: [
      { find: /^lucide-react$/, replacement: source("./src/icons.ts") },
      { find: /^react$/, replacement: source("./src/host-react.ts") },
    ],
  },
  build: {
    target: "chrome120",
    // The plugin is the final module. Vite library mode otherwise keeps whitespace.
    rolldownOptions: {
      output: {
        minify: true,
        comments: false,
      },
    },
    lib: { entry: "src/plugin.tsx", formats: ["es"], fileName: () => "plugin.mjs" },
  },
});
