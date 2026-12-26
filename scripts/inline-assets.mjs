import { readingTable } from "./reading-table.mjs";
import { readFile } from "node:fs/promises";
import { packAsset } from "./pack-asset.mjs";
import { build, minify } from "vite";

// Compile the worker independently so it stays out of the main execution
// context. The plugin loader only downloads a single file.
async function bundleWorker(entry) {
  const [result] = await build({
    configFile: false,
    logLevel: "warn",
    build: {
      target: "chrome120",
      write: false,
      lib: { entry, formats: ["es"] },
      rolldownOptions: { output: { codeSplitting: false, minify: true, comments: false } },
    },
  });
  const [chunk] = result.output;
  if (result.output.length !== 1 || chunk.type !== "chunk" || chunk.imports.length ||
      chunk.dynamicImports.some(path => path !== chunk.fileName))
    throw new Error(`Expected a standalone worker for ${entry}`);
  return chunk.code;
}

// Keep source order for autocomplete. Resolve multi-codepoint sequences once
// at build time and defer constructing the lookup map until the first use.
async function packShortcodes(path) {
  const codes = JSON.parse(await readFile(path, "utf8"));
  const rows = Object.entries(codes).map(([hex, aliases]) => {
    const glyph = String.fromCodePoint(...hex.split("-").map(code => parseInt(code, 16)));
    const names = [aliases].flat();
    if (names.some(name => /\s/.test(name))) throw new Error("Unexpected whitespace in shortcode");
    return [glyph, ...names].join(" ");
  });
  return 'export default ' + JSON.stringify(rows.join("\n")) + ';';
}

export function inlineAssets() {
  return {
    name: "lyssna-inline-assets",
    enforce: "pre",
    async load(id) {
      const [path, query] = id.split("?");
      // Plain worklets and workers already run standalone. Keep runtime
      // imports intact and minify the script before embedding it as text.
      if (query === "inline-script") {
        const result = await minify(path, await readFile(path, "utf8"), { module: false });
        if (result.errors.length) throw new Error(result.errors.map(error => error.message).join("\n"));
        return "export default " + JSON.stringify(result.code) + ";";
      }
      // Keep lazy JSON imports compact and independent of checkout line endings.
      if (query === "raw" && path.endsWith(".json")) {
        const data = JSON.parse(await readFile(path, "utf8"));
        return "export default " + JSON.stringify(JSON.stringify(data)) + ";";
      }
      if (query === "shortcodes&raw") return packShortcodes(path);
      if (query === "reading-table") {
        const packed = packAsset(await readingTable());
        return `export default "${packed}";`;
      }
      if (query !== "gzip" && query !== "packed-worker") return;
      const source = query === "gzip" ? await readFile(path) : await bundleWorker(path);
      const packed = packAsset(source);
      return `export default "${packed}";`;
    },
  };
}
