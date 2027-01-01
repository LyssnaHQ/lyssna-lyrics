import { readingTable } from "./reading-table.mjs";
import { readFile } from "node:fs/promises";
import { packAsset } from "./pack-asset.mjs";
import { build, minify } from "vite";

// Keep the font revision independent of plugin releases. These URLs are
// immutable so the browser can reuse each weight and Unicode range across
// updates. Bump the pin only after the new WOFF2 files are public.
const fontRevision = "3aa73f575ffa16d37712d21759271625fa7c3cdc";
const cjkRevision = "aa53f1cede2734545477b70b915ec911106352f7";

// Rewrite before Vite inlines the files. Keep the same format hint for
// both hosts, including variable fonts. Never embed a private build URL.
function hostedFonts(css) {
  const result = css.replace(/url\((["']?)\.\/([\w-]+\.woff2)\1\)(\s*format\([^)]+\))/g,
    (_, quote, file, format) => {
      const revision = file.startsWith("noto-cjk-") ? cjkRevision : fontRevision;
      const cdn = `https://cdn.jsdelivr.net/gh/LyssnaHQ/lyssna-lyrics@${revision}/src/fonts/${file}`;
      const mirror = `https://raw.githubusercontent.com/LyssnaHQ/lyssna-lyrics/${revision}/src/fonts/${file}`;
      return `url(${cdn})${format},url(${mirror})${format}`;
    });
  if (/url\((?!https:\/\/)/.test(result)) throw new Error("Unsupported font source");
  return result;
}

// Compile the bootstrap and each worker as independent scripts to embed
// in the single plugin download.
export async function bundleScript(entry, format = "es", define) {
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
    throw new Error(`Expected a standalone script for ${entry}`);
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
        // Only compact + and - between operands to preserve adjacent signs.
        const source = await readFile(path, "utf8");
        if (source.includes("#") || source.includes("/*")) return;
        const compact = source.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, " ")
          .replace(/(?<=[\w.)\]]) ([+-]) (?=[\w.(])/g, "$1")
          .replace(/ *([(){};,*/=<>?:]) */g, "$1")
          .replace(/(\d)\.0\b/g, "$1.").replace(/\b0\.(?=\d)/g, ".").trim();
        return "export default " + JSON.stringify(compact) + ";";
      }
      if (query === "inline-script" && path.endsWith(".ts")) {
        const define = engine && path.endsWith("/romanization-worker.ts")
          ? { "import.meta.env.LYSSNA_PRIVATE_ENGINE": engine } : undefined;
        return "export default " + JSON.stringify(await bundleScript(path, "iife", define)) + ";";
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
      // Module workers share the main or panel text stream.
      if (query === "panel-worker" || query === "module-worker")
        return "export default " + JSON.stringify(await bundleScript(path)) + ";";
    },
  };
}
