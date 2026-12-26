import { readFile } from "node:fs/promises";
import { packAsset } from "./pack-asset.mjs";

// Autocomplete starts at two characters. Store the prefix once per group
// and keep the original alias priority within each group.
function packShortcodes(text) {
  const groups = new Map();
  for (const row of text.trimEnd().split(/\r?\n/)) {
    const [name, glyph, extra] = row.split(" ");
    if (!name || !glyph || extra !== undefined) throw new Error("Invalid emoji shortcode row");
    const prefix = name.slice(0, 2);
    if (!groups.has(prefix)) groups.set(prefix, []);
    groups.get(prefix).push(name.slice(2), glyph);
  }
  return Object.fromEntries([...groups].map(([prefix, words]) => [prefix, words.join(" ")]));
}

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
      const shortcodes = id.endsWith("?raw&shortcodes");
      if (!stylesheet && !shortcodes) return;
      if (stylesheet && (code.length < 1024 || code.includes("data:font/") || code.includes("__VITE_ASSET__"))) return;
      const match = /^export default (".*");?$/s.exec(code.trim());
      if (!match && shortcodes) throw new Error("Could not read the emoji shortcode table");
      if (!match) return;
      const key = shortcodes ? "shortcodes" : id.slice(sourceRoot.length);
      const text = JSON.parse(match[1]);
      assets.set(key, shortcodes ? packShortcodes(text) : text);
      return {
        code: `import assets from "${moduleId}";
          export default assets[${JSON.stringify(key)}];`,
        map: null,
      };
    },
    async renderChunk(code, chunk) {
      if (!code.includes(placeholder)) return;
      // The seasonal module also has styles, but uses its own SVGs.
      if (chunk.moduleIds.includes(sourceRoot + "icons.ts")) {
        const file = new URL("../vendor/lucide-react-1.76.0/icons.json", import.meta.url);
        const shapes = JSON.parse(await readFile(file, "utf8"));
        for (const [name, icon] of Object.entries(shapes)) assets.set(name, icon);
      }
      // Transform order depends on worker scheduling. Keep builds reproducible.
      // Group similar data within gzip's sliding window. Small stylesheets
      // benefit most from being adjacent. Keep icon names in lexical order.
      const keys = [...assets.keys()].sort();
      const sheets = keys.filter(key => key.endsWith(".css?inline"));
      sheets.sort((a, b) => assets.get(a).length - assets.get(b).length);
      const icons = keys.filter(key => Array.isArray(assets.get(key)));
      const rows = keys.filter(key => key === "shortcodes");
      const order = [...sheets, ...icons, ...rows];
      if (order.length !== keys.length) throw new Error("Unexpected embedded asset");
      const sorted = Object.fromEntries(order.map(key => [key, assets.get(key)]));
      const packed = packAsset(JSON.stringify(sorted));
      return { code: code.replace(placeholder, packed), map: null };
    },
  };
}
