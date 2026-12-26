import { packIcons } from "./icons.mjs";
import { gzipSync } from "node:zlib";

// The plugin ships as one ES module. Pack its large text assets together
// so the browser needs only one decompression stream during module import.
export function compressText() {
  const assets = new Map();
  let sourceRoot;
  const moduleId = "virtual:lyssna-assets";
  const placeholder = "__LYSSNA_COMPRESSED_TEXT__";
  return {
    name: "lyssna-compressed-text",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      sourceRoot = config.root + "/src/";
    },
    resolveId(id) {
      if (id === moduleId) return "\0" + id;
    },
    load(id) {
      if (id !== "\0" + moduleId) return;
      return `import { inflate } from "/src/inline-assets.ts";
        export default await inflate("${placeholder}").json();`;
    },
    transform(code, id) {
      // Vite already minified the CSS and resolved its URLs. Leave small
      // sheets, embedded WOFF2 fonts and unresolved assets alone.
      const stylesheet = id.startsWith(sourceRoot) && id.endsWith(".css?inline");
      const shortcodes = id.endsWith("?shortcodes&raw");
      if (!stylesheet && !shortcodes) return;
      if (code.length < 1024 || code.includes("data:font/") || code.includes("__VITE_ASSET__")) return;
      const match = /^export default (".*");?$/s.exec(code.trim());
      if (!match) return;
      const key = shortcodes ? id.split("/node_modules/").at(-1) : id.slice(sourceRoot.length);
      assets.set(key, JSON.parse(match[1]));
      return {
        code: `import assets from "${moduleId}";
          export default assets[${JSON.stringify(key)}];`,
        map: null,
      };
    },
    async renderChunk(code) {
      if (!code.includes(placeholder)) return;
      code = await packIcons(code, assets);
      // Transform order depends on worker scheduling. Keep builds reproducible.
      const sorted = Object.fromEntries([...assets.keys()].sort().map(key => [key, assets.get(key)]));
      const packed = gzipSync(JSON.stringify(sorted), { level: 9 }).toString("base64");
      return { code: code.replace(placeholder, packed), map: null };
    },
  };
}
