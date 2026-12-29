import { readFile } from "node:fs/promises";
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
    // The leading string indexes the rows by the second character.
    // A space stands for the end of a one-letter name.
    const row = table[prefix[0]] ??= [""];
    row[0] += prefix[1] ?? " ";
    row.push(names.concat(values).join(" "));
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

// Compile the typed icon registry to a single ordered array binding.
// Build names and payloads in the same loop, leaving export aliases intact.
async function packIcons(code, ast, icons) {
  const file = new URL("../vendor/lucide-react-1.76.0/icons.json", import.meta.url);
  const shapes = JSON.parse(await readFile(file, "utf8"));
  const bindings = ast.body.flatMap(node => node.declaration?.declarations ?? [])
    .filter(node => node.init?.name === "registry");
  if (bindings.length !== 1 || bindings[0].id.type !== "ObjectPattern")
    throw new Error("Expected a single destructured icon registry");
  const { id, init } = bindings[0];
  const names = [];
  icons.length = 0;
  for (const field of id.properties) {
    const key = field.key?.value ?? field.key?.name;
    if (field.computed || field.value?.type !== "Identifier" || !Object.hasOwn(shapes, key))
      throw new Error("Invalid packed icon at " + field.start);
    const [nodes, ...aliases] = shapes[key];
    // A plain path only needs its drawing instructions.
    const packed = nodes.map(([tag, attrs]) =>
      tag === "path" && typeof attrs.d === "string" && Object.keys(attrs).length === 1
        ? attrs.d : [tag, attrs]);
    names.push(field.value.name);
    const classes = aliases.map(alias => " lucide-" + alias).join("");
    icons.push(classes ? [key, packed, classes] : [key, packed]);
  }
  if (!icons.length) throw new Error("Empty icon registry");
  return {
    code: 'import { createIcons } from "./icon";\n' + code.slice(0, id.start) +
      "[" + names.join(", ") + "] = createIcons()" + code.slice(init.end),
    map: null,
  };
}

// Refer to a hoisted function so panel-specific data can be compressed
// separately from the script without an extra request at runtime.
function panelData(key, value) {
  const name = "__LYSSNA_" + key.replace(/[^a-z0-9]/gi, "_").toUpperCase() + "__";
  return { code: "export default " + name + "();", meta: { lyssnaPanelData: { name, value } }, map: null };
}

function isScript(id) {
  return id.endsWith("?inline-script") || id.endsWith("?module-worker");
}

// The main entry and its text assets share a dictionary and a decoder.
// Pass the table directly to inlinePanels. The other builds load their
// own compressed text without the plugin's startup module.
export function compressText() {
  const entry = { name: "__lyssnaAssets", bytes: null };
  const assets = new Map();
  const icons = [];
  let sourceRoot, assetRoot, main, split;
  const moduleId = "virtual:lyssna-assets";
  const placeholder = "__LYSSNA_COMPRESSED_TEXT__";
  function embed(key, value) {
    assets.set(key, value);
    // Encode paths as valid identifiers until renderChunk knows every index.
    const token = "__LYSSNA_SLOT_" + Buffer.from(key).toString("hex") + "__";
    return {
      meta: { lyssnaAsset: true },
      code: `import assets from "${moduleId}"; export default assets[${token}];`,
      map: null,
    };
  }

  return {
    name: "lyssna-compressed-text",
    api: entry,
    apply: "build",
    enforce: "post",
    configResolved(config) {
      main = config.build.lib?.entry === "src/plugin.tsx";
      split = config.define?.["import.meta.env.LYSSNA_PRIVATE_PANELS"] === "true";
      sourceRoot = config.root + "/src/";
      assetRoot = config.root + "/assets/";
    },
    resolveId(id) {
      if (id === moduleId) return "\0" + id;
    },
    load(id) {
      if (id !== "\0" + moduleId) return;
      if (main) return "export default " + entry.name + ";";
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
      // Private panels cache their own styles and images. Single-file
      // builds compress these alongside the rest of the asset table.
      const panel = id.endsWith("?inline&panel");
      if (panel) {
        if (split && !svg) return;
        id = id.slice(0, -"&panel".length);
      }
      const stylesheet = id.startsWith(sourceRoot) && id.endsWith(".css?inline");
      const html = id.startsWith(sourceRoot) && /-(skeleton|dialog)\.html\?raw$/.test(id);
      const shortcodes = id.endsWith("?raw&shortcodes");
      const gibberish = id.endsWith("?raw&gibberish");
      const shader = main && id.endsWith(".glsl?raw");
      const script = id.startsWith(sourceRoot) && isScript(id);
      if (!svg && !stylesheet && !html && !shortcodes && !gibberish && !script && !shader) return;
      if (stylesheet && (code.includes("data:font/") || code.includes("__VITE_ASSET__"))) return;
      const match = /^export default (".*");?$/s.exec(code.trim());
      if (!match && !stylesheet) throw new Error("Could not read asset " + id);
      if (!match) return;
      const text = JSON.parse(match[1]);
      if (shader) return embed(id, text);
      if (panel && split) return panelData(id.slice(assetRoot.length, -"?inline".length), text);
      // These templates have only block, flex or grid siblings.
      if (html) return embed(id.slice(sourceRoot.length), text.trim().replace(/>\s+</g, "><"));
      if (shortcodes) {
        const groups = packPrefixes(text.trimEnd().split(/\r?\n/).map(row => row.split(" ")));
        // Only Review uses these entries. Keep them in its cached file
        // so a plugin update need not transfer the same glyphs again.
        if (main && split) return panelData("shortcodes", groups);
        return embed("shortcodes", groups);
      }
      if (gibberish) return embed("gibberish", packGibberish(text));
      return embed(id.slice(svg ? assetRoot.length : sourceRoot.length), text);
    },
    async renderChunk(code, chunk) {
      const table = code.includes(main ? entry.name : placeholder);
      if (!table && !code.includes("__LYSSNA_SLOT_")) return;
      // The seasonal module also has styles, but uses its own SVGs.
      const shapes = main || chunk.moduleIds.includes(sourceRoot + "icons.ts") ? icons : {};
      // Transform order depends on worker scheduling. Keep builds reproducible.
      // Keep styles with common selectors near one another.
      // The slots only control storage. Imports determine CSS cascade order.
      const keys = [...assets.keys()].sort();
      const sheets = keys.filter(key => key.endsWith(".css?inline"));
      const scoped = key => assets.get(key).includes(".lyssna-lyrics-view");
      sheets.sort((a, b) => Number(scoped(b)) - Number(scoped(a)) || assets.get(a).length - assets.get(b).length);
      // Keep GLSL sources together at the end of the worker scripts.
      // They share the existing text stream and never need a separate fetch.
      const scripts = keys.filter(isScript);
      const shaders = keys.filter(key => key.endsWith(".glsl?raw"));
      const images = keys.filter(key => /\.svg(?:\?.*)?$/.test(key));
      const paths = keys.filter(key => key.endsWith(".paths.json"));
      const dictionaries = keys.filter(key => key.endsWith(".packed.json"));
      const html = keys.filter(key => key.endsWith(".html?raw"));
      const text = [[...scripts, ...shaders], sheets, html].filter(group => group.length);
      const groups = [...text, images, paths, dictionaries];
      if (assets.has("gibberish")) groups.push(["gibberish"]);
      if (assets.has("shortcodes")) groups.push(["shortcodes"]);
      const { sections, slots } = assetTable(assets, groups, shapes);
      code = code.replace(/__LYSSNA_SLOT_([0-9a-f]+)__/g, (_, encoded) => {
        const key = Buffer.from(encoded, "hex").toString();
        if (!slots.has(key)) throw new Error("Unknown embedded asset " + key);
        return String(slots.get(key));
      });
      if (!table) return { code, map: null };
      // The icon section comes first, followed by scripts, styles and HTML.
      if (main) {
        entry.bytes = Buffer.from(sections.join(""));
        return { code, map: null };
      }
      const packed = await packAsset(sections);
      return { code: code.replace(placeholder, packed), map: null };
    },
  };
}
