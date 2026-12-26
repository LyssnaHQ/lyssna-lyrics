import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { build } from "vite";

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

export function inlineAssets() {
  return {
    name: "lyssna-inline-assets",
    async load(id) {
      const [path, query] = id.split("?");
      if (query !== "gzip" && query !== "packed-worker") return;
      const source = query === "gzip" ? await readFile(path) : await bundleWorker(path);
      const packed = gzipSync(source, { level: 9 }).toString("base64");
      return `export default "${packed}";`;
    },
  };
}
