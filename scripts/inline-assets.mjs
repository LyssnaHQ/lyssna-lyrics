import { readingTable } from "./reading-table.mjs";
import { readFile } from "node:fs/promises";
import { packAsset } from "./pack-asset.mjs";
import { build, minify } from "vite";

// Keep the font revision independent of plugin releases. These URLs are
// immutable so the browser can reuse each weight and Unicode range across
// updates. Bump the pin only after the new WOFF2 files are public.
const fontRevision = "3aa73f575ffa16d37712d21759271625fa7c3cdc";
const fontCdn = `https://cdn.jsdelivr.net/gh/LyssnaHQ/lyssna-lyrics@${fontRevision}/src/fonts/`;
const fontMirror = `https://raw.githubusercontent.com/LyssnaHQ/lyssna-lyrics/${fontRevision}/src/fonts/`;

// Rewrite before Vite inlines the files. Keep the same format hint for
// both hosts, including variable fonts. Never embed a private build URL.
function hostedFonts(css) {
  const result = css.replace(/url\((["']?)\.\/([\w-]+\.woff2)\1\)(\s*format\([^)]+\))/g,
    (_, quote, file, format) => `url(${fontCdn}${file})${format},url(${fontMirror}${file})${format}`);
  if (/url\((?!https:\/\/)/.test(result)) throw new Error("Unsupported font source");
  return result;
}

// Compile the worker independently so it stays out of the main execution
// context. The plugin loader only downloads a single file.
async function bundleWorker(entry, format = "es", define) {
  const [result] = await build({
    configFile: false,
    define,
    logLevel: "warn",
    build: {
      target: "chrome120",
      write: false,
      lib: { entry, formats: [format], name: "LyssnaWorker" },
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
  let engine;
  return {
    name: "lyssna-inline-assets",
    enforce: "pre",
    configResolved(config) {
      engine = config.define?.["import.meta.env.LYSSNA_PRIVATE_ENGINE"];
    },
    async load(id) {
      const [path, query] = id.split("?");
      if (query === "inline" && path.endsWith(".css") && path.includes("/src/fonts/"))
        return hostedFonts(await readFile(path, "utf8"));
      if (query === "raw" && path.endsWith(".glsl")) {
        // These shaders have no preprocessor directives or block comments.
        // Keep arithmetic tokens separate, including adjacent minus signs.
        const source = await readFile(path, "utf8");
        if (source.includes("#") || source.includes("/*")) return;
        const compact = source.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, " ")
          .replace(/ *([(){};,]) */g, "$1").trim();
        return "export default " + JSON.stringify(compact) + ";";
      }
      if (query === "inline-script" && path.endsWith(".ts")) {
        const define = engine && path.endsWith("/romanization-worker.ts")
          ? { "import.meta.env.LYSSNA_PRIVATE_ENGINE": engine } : undefined;
        return "export default " + JSON.stringify(await bundleWorker(path, "iife", define)) + ";";
      }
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
      if (query === "reading-table") {
        const packed = await packAsset(await readingTable(path));
        return `export default "${packed}";`;
      }
      // Panels already have their own compressed stream. Keep their
      // standalone module workers as source inside it.
      if (query === "panel-worker")
        return "export default " + JSON.stringify(await bundleWorker(path)) + ";";
      if (query !== "packed-worker") return;
      const packed = await packAsset([await bundleWorker(path)]);
      return `export default "${packed}";`;
    },
  };
}
