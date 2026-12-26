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

// One JSON object, split between groups so each compresses separately.
function jsonSections(assets, groups) {
  const keys = groups.flat();
  if (keys.length !== assets.size || new Set(keys).size !== assets.size) throw new Error("Unexpected embedded asset");
  if (!keys.length) return ["{}"];
  const sections = groups.filter(group => group.length).map((group, index) => {
    const entries = group.map(key => [key, assets.get(key)]);
    return (index ? "," : "{") + JSON.stringify(Object.fromEntries(entries)).slice(1, -1);
  });
  sections[sections.length - 1] += "}";
  return sections;
}

// The plugin ships as one ES module. Pack its large text assets together
// so the browser needs only one decompression stream during module import.
export function compressText() {
  const assets = new Map();
  let sourceRoot, assetRoot;
  const moduleId = "virtual:lyssna-assets";
  const placeholder = "__LYSSNA_COMPRESSED_TEXT__";
  function embed(key, value) {
    assets.set(key, value);
    return {
      code: `import assets from "${moduleId}"; export default assets[${JSON.stringify(key)}];`,
      map: null,
    };
  }

  return {
    name: "lyssna-compressed-text",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      sourceRoot = config.root + "/src/";
      assetRoot = config.root + "/assets/";
    },
    resolveId(id) {
      if (id === moduleId) return "\0" + id;
    },
    load(id) {
      if (id !== "\0" + moduleId) return;
      return `import { inflate } from "/src/inline-assets.ts";
        export default await inflate("${placeholder}").json();`;
    },
    async transform(code, id) {
      // Keep the SVG URLs Vite generated. Path collections are default
      // JSON imports so TypeScript can check every shape name.
      if (id.startsWith(sourceRoot) && id.endsWith(".paths.json"))
        return embed(id.slice(sourceRoot.length), JSON.parse(await readFile(id, "utf8")));
      const svg = id.startsWith(assetRoot) && code.startsWith('export default "data:image/svg+xml,');
      // Vite already minified the CSS and resolved its URLs. Leave
      // embedded WOFF2 fonts and unresolved assets alone.
      const stylesheet = id.startsWith(sourceRoot) && id.endsWith(".css?inline");
      const shortcodes = id.endsWith("?raw&shortcodes");
      const gibberish = id.endsWith("?raw&gibberish");
      const script = id.startsWith(sourceRoot) && id.endsWith("?inline-script");
      if (!svg && !stylesheet && !shortcodes && !gibberish && !script) return;
      if (stylesheet && (code.includes("data:font/") || code.includes("__VITE_ASSET__"))) return;
      const match = /^export default (".*");?$/s.exec(code.trim());
      if (!match && !stylesheet) throw new Error("Could not read asset " + id);
      if (!match) return;
      const text = JSON.parse(match[1]);
      if (shortcodes) return embed("shortcodes", packPrefixes(text.trimEnd().split(/\r?\n/).map(row => row.split(" "))));
      if (gibberish) return embed("gibberish", packGibberish(text));
      return embed(id.slice(svg ? assetRoot.length : sourceRoot.length), text);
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
      const paths = keys.filter(key => key.endsWith(".paths.json") || /\.svg(?:\?.*)?$/.test(key));
      const groups = [scripts, icons, sheets, paths];
      if (assets.has("gibberish")) groups.push(["gibberish"]);
      if (assets.has("shortcodes")) groups.push(["shortcodes"]);
      const packed = await packAsset(jsonSections(assets, groups));
      return { code: code.replace(placeholder, packed), map: null };
    },
  };
}
