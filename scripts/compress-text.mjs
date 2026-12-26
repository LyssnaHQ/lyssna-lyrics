import { packIcons } from "./icons.mjs";
import { packAsset } from "./pack-asset.mjs";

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
      // Group similar data within gzip's sliding window. Small stylesheets
      // benefit most from being adjacent. Keep icon names in lexical order.
      const keys = [...assets.keys()].sort();
      const sheets = keys.filter(key => key.endsWith(".css?inline"));
      sheets.sort((a, b) => assets.get(a).length - assets.get(b).length);
      const icons = keys.filter(key => Array.isArray(assets.get(key)));
      const rows = keys.filter(key => key.endsWith("?shortcodes&raw"));
      const order = [...sheets, ...icons, ...rows];
      if (order.length !== keys.length) throw new Error("Unexpected embedded asset");
      const sorted = Object.fromEntries(order.map(key => [key, assets.get(key)]));
      const packed = packAsset(JSON.stringify(sorted));
      return { code: code.replace(placeholder, packed), map: null };
    },
  };
}
