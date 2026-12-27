import { readFile } from "node:fs/promises";
import { Visitor } from "vite";
import { packAsset } from "./pack-asset.mjs";

// Store a common start as a single digit. A zero escapes literal digits.
function packSpelling(key, value) {
  let same = 0;
  while (same < 9 && same < key.length && key[same] === value[same]) same++;
  return same || /^\d/.test(value) ? same + value.slice(same) : value;
}

// A pair of regional indicators often repeats the name's last two letters.
// Leave an empty field only when the suffix determines the exact glyph.
function packGlyph(key, value) {
  const code = key.slice(-2);
  if (!/^[a-z]{2}$/.test(code)) return value;
  const offset = 0x1f1e6 - 97;
  const flag = String.fromCodePoint(offset + code.charCodeAt(0), offset + code.charCodeAt(1));
  return value === flag ? "" : value;
}

// See src/prefix-table.ts. Preserve suggestion order within each prefix.
// Keeping similarly spelled words adjacent helps the compressor.
function packPrefixes(entries, spellings = false) {
  const groups = new Map();
  for (const [key, value, extra] of entries) {
    if (!key || !value || extra !== undefined || key.includes(" ") || value.includes(" "))
      throw new Error("Invalid dictionary entry");
    const prefix = key.slice(0, 2);
    if (!groups.has(prefix)) groups.set(prefix, { names: [], values: [] });
    const { names, values } = groups.get(prefix);
    names.push(key.slice(2));
    if (spellings) values.push(packSpelling(key, value));
    else names.push(packGlyph(key, value));
  }
  const table = Object.create(null);
  for (const [prefix, { names, values }] of groups) {
    const row = table[prefix[0]] ??= Object.create(null);
    row[prefix[1] ?? ""] = names.concat(values).join(" ");
  }
  return table;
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
  return packPrefixes(Object.entries(dictionary).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0), true);
}

// The first slot holds the icons. The remaining assets get consecutive
// slots after sorting, independently of the order of Vite transforms.
function assetTable(assets, groups, icons) {
  const slots = new Map();
  const sections = ["[" + JSON.stringify(icons)];
  for (const keys of groups) {
    if (!keys.length) continue;
    const values = keys.map(key => {
      if (slots.has(key) || !assets.has(key)) throw new Error("Unexpected embedded asset " + key);
      slots.set(key, slots.size + 1);
      return assets.get(key);
    });
    sections.push("," + JSON.stringify(values).slice(1, -1));
  }
  if (slots.size !== assets.size) throw new Error("Missing embedded asset");
  sections[sections.length - 1] += "]";
  return { sections, slots };
}

// The registry type-checks names against the vendored icon data. Store
// those names once for CSS and displayName, then call packedIcon by slot.
async function packIcons(code, ast, icons) {
  const file = new URL("../vendor/lucide-react-1.76.0/icons.json", import.meta.url);
  const shapes = JSON.parse(await readFile(file, "utf8"));
  const parts = [];
  let start = 0;
  icons.length = 0;
  new Visitor({
    CallExpression(node) {
      if (node.callee.name !== "packedIcon") return;
      const [key] = node.arguments;
      if (node.arguments.length !== 1 || key.type !== "Literal" || !Object.hasOwn(shapes, key.value))
        throw new Error("Expected a literal packed icon name at " + node.start);
      const [nodes, ...aliases] = shapes[key.value];
      // A plain path only needs its drawing instructions.
      const packed = nodes.map(([tag, attrs]) =>
        tag === "path" && typeof attrs.d === "string" && Object.keys(attrs).length === 1
          ? attrs.d : [tag, attrs]);
      parts.push(code.slice(start, key.start), icons.length);
      icons.push(aliases.length ? [key.value, packed, aliases] : [key.value, packed]);
      start = key.end;
    },
  }).visit(ast);
  if (!icons.length) throw new Error("Missing icon registry");
  return { code: parts.join("") + code.slice(start), map: null };
}

// The plugin ships as one ES module. Pack its large text assets together
// so the browser needs only one decompression stream during module import.
export function compressText() {
  const assets = new Map();
  const icons = [];
  let sourceRoot, assetRoot, main;
  const moduleId = "virtual:lyssna-assets";
  const placeholder = "__LYSSNA_COMPRESSED_TEXT__";
  function embed(key, value) {
    assets.set(key, value);
    // Encode paths as valid identifiers until renderChunk knows every index.
    const token = "__LYSSNA_SLOT_" + Buffer.from(key).toString("hex") + "__";
    return {
      code: `import assets from "${moduleId}"; export default assets[${token}];`,
      map: null,
    };
  }

  return {
    name: "lyssna-compressed-text",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      main = config.build.lib?.entry === "src/plugin.tsx";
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
      if (id === sourceRoot + "icons.ts") return packIcons(code, this.parse(code, { lang: "ts" }), icons);
      // Keep JSON imports typed in source. Pack the section dictionary
      // only in the main plugin so other entries can tree-shake it.
      if (id.startsWith(sourceRoot) && (id.endsWith(".paths.json") || (main && id.endsWith(".packed.json"))))
        return embed(id.slice(sourceRoot.length), JSON.parse(await readFile(id, "utf8")));
      const svg = id.startsWith(assetRoot) && code.startsWith('export default "data:image/svg+xml,');
      // Vite already minified the CSS and resolved its URLs. Leave
      // embedded WOFF2 fonts and unresolved assets alone.
      const stylesheet = id.startsWith(sourceRoot) && id.endsWith(".css?inline");
      const skeleton = id.startsWith(sourceRoot) && id.endsWith("-skeleton.html?raw");
      const shortcodes = id.endsWith("?raw&shortcodes");
      const gibberish = id.endsWith("?raw&gibberish");
      const script = id.startsWith(sourceRoot) && id.endsWith("?inline-script");
      if (!svg && !stylesheet && !skeleton && !shortcodes && !gibberish && !script) return;
      if (stylesheet && (code.includes("data:font/") || code.includes("__VITE_ASSET__"))) return;
      const match = /^export default (".*");?$/s.exec(code.trim());
      if (!match && !stylesheet) throw new Error("Could not read asset " + id);
      if (!match) return;
      const text = JSON.parse(match[1]);
      // Loading placeholders use only block, flex and grid layouts.
      if (skeleton) return embed(id.slice(sourceRoot.length), text.trim().replace(/>\s+</g, "><"));
      if (shortcodes) return embed("shortcodes", packPrefixes(text.trimEnd().split(/\r?\n/).map(row => row.split(" "))));
      if (gibberish) return embed("gibberish", packGibberish(text));
      return embed(id.slice(svg ? assetRoot.length : sourceRoot.length), text);
    },
    async renderChunk(code, chunk) {
      if (!code.includes(placeholder)) {
        if (code.includes("__LYSSNA_SLOT_")) throw new Error("Embedded assets must share one chunk");
        return;
      }
      // The seasonal module also has styles, but uses its own SVGs.
      const shapes = chunk.moduleIds.includes(sourceRoot + "icons.ts") ? icons : {};
      // Transform order depends on worker scheduling. Keep builds reproducible.
      // Group sheets sharing the lyrics view selectors within gzip's window.
      // The slots only control storage. Imports determine CSS cascade order.
      const keys = [...assets.keys()].sort();
      const sheets = keys.filter(key => key.endsWith(".css?inline"));
      const scoped = key => assets.get(key).includes(".lyssna-lyrics-view");
      sheets.sort((a, b) => Number(scoped(b)) - Number(scoped(a)) || assets.get(a).length - assets.get(b).length);
      const scripts = keys.filter(key => key.endsWith("?inline-script"));
      const images = keys.filter(key => /\.svg(?:\?.*)?$/.test(key));
      const paths = keys.filter(key => key.endsWith(".paths.json"));
      const dictionaries = keys.filter(key => key.endsWith(".packed.json"));
      const html = keys.filter(key => key.endsWith(".html?raw"));
      const groups = [scripts, sheets, html, images, paths, dictionaries];
      if (assets.has("gibberish")) groups.push(["gibberish"]);
      if (assets.has("shortcodes")) groups.push(["shortcodes"]);
      const { sections, slots } = assetTable(assets, groups, shapes);
      code = code.replace(/__LYSSNA_SLOT_([0-9a-f]+)__/g, (_, encoded) => {
        const key = Buffer.from(encoded, "hex").toString();
        if (!slots.has(key)) throw new Error("Unknown embedded asset " + key);
        return String(slots.get(key));
      });
      const packed = await packAsset(sections);
      return { code: code.replace(placeholder, packed), map: null };
    },
  };
}
