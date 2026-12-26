import { readFile } from "node:fs/promises";
import { packAsset } from "./pack-asset.mjs";

// Autocomplete starts at two characters. Preserve priority within a group.
function packPrefixes(entries) {
  const groups = new Map();
  for (const [key, value, extra] of entries) {
    if (!key || !value || extra !== undefined || key.includes(" ") || value.includes(" "))
      throw new Error("Invalid dictionary entry");
    const prefix = key.slice(0, 2);
    if (!groups.has(prefix)) groups.set(prefix, []);
    groups.get(prefix).push(key.slice(2), value);
  }
  return Object.fromEntries([...groups].map(([prefix, words]) => [prefix, words.join(" ")]));
}

// Resolve ordered replacements once. Walking backwards makes the final
// output of each subsequent replacement available to the preceding one.
function packGibberish(text) {
  const dictionary = Object.create(null);
  for (const row of text.split(/\r?\n/).reverse()) {
    if (!row || row.startsWith("#")) continue;
    const [word, spelling, extra] = row.split("=");
    if (!word || !spelling || extra !== undefined) throw new Error("Invalid Gibberish spelling");
    dictionary[word] = dictionary[spelling] ?? spelling;
  }
  return packPrefixes(Object.entries(dictionary).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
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
      const gibberish = id.endsWith("?raw&gibberish");
      const script = id.startsWith(sourceRoot) && id.endsWith("?inline-script");
      if (!stylesheet && !shortcodes && !gibberish && !script) return;
      if (stylesheet && (code.length < 1024 || code.includes("data:font/") || code.includes("__VITE_ASSET__"))) return;
      const match = /^export default (".*");?$/s.exec(code.trim());
      if (!match && !stylesheet) throw new Error("Could not read asset " + id);
      if (!match) return;
      const key = shortcodes ? "shortcodes" : gibberish ? "gibberish" : id.slice(sourceRoot.length);
      const text = JSON.parse(match[1]);
      if (shortcodes) assets.set(key, packPrefixes(text.trimEnd().split(/\r?\n/).map(row => row.split(" "))));
      else if (gibberish) assets.set(key, packGibberish(text));
      else assets.set(key, text);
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
      const scripts = keys.filter(key => key.endsWith("?inline-script"));
      const order = [...sheets, ...icons, ...scripts];
      if (assets.has("gibberish")) order.unshift("gibberish");
      if (assets.has("shortcodes")) order.push("shortcodes");
      if (order.length !== keys.length) throw new Error("Unexpected embedded asset");
      const sorted = Object.fromEntries(order.map(key => [key, assets.get(key)]));
      const packed = packAsset(JSON.stringify(sorted));
      return { code: code.replace(placeholder, packed), map: null };
    },
  };
}
