import { packAsset } from "./pack-asset.mjs";
import { compareNames, packWords } from "./pack-words.mjs";

// Rolldown emits a small entry that re-exports the plugin, the static
// plugin graph and a single dynamic Creator chunk. Reject changes to that
// contract instead of producing a release that needs extra JS files.
function pluginChunks(bundle) {
  const chunks = Object.values(bundle).filter(file => file.type === "chunk");
  const entry = chunks.find(chunk => chunk.isEntry);
  const main = bundle[entry?.imports[0]];
  const editor = bundle[main?.dynamicImports[0]];
  if (chunks.length !== 3 || !entry || !main || !editor ||
      entry.imports.length !== 1 || entry.dynamicImports.length ||
      main.imports.length || main.dynamicImports.length !== 1 ||
      editor.imports.length !== 1 || editor.imports[0] !== main.fileName ||
      editor.dynamicImports.length || !editor.exports.includes("CreatorSurface"))
    throw new Error("Expected one plugin entry and one embedded editor");
  return { entry, main, editor };
}

// Use the plugin's local names as its exports. Native ES module imports
// keep mutable bindings live, including diagnostics enabled after opening.
function sharedBindings(facade, exports, imports) {
  if (facade.length !== 1 || facade[0].type !== "ExportNamedDeclaration" ||
      facade[0].specifiers.length !== 1 || facade[0].specifiers[0].exported.name !== "default" ||
      exports?.type !== "ExportNamedDeclaration" || imports?.type !== "ImportDeclaration" ||
      facade[0].source?.value !== imports.source.value)
    throw new Error("Unexpected editor linkage");

  const names = new Map(exports.specifiers.map(item => [item.exported.name, item.local.name]));
  const start = names.get(facade[0].specifiers[0].local.name);
  if (!start) throw new Error("Missing plugin entry");

  const shared = new Set();
  // Adjacent short local aliases compress better in the embedded import.
  const sorted = [...imports.specifiers].sort((a, b) => compareNames(a.local.name, b.local.name));
  const aliases = sorted.map(item => {
    const name = names.get(item.imported?.name);
    if (!name || name === "then") throw new Error("Invalid editor binding");
    shared.add(name);
    return name === item.local.name ? name : name + " as " + item.local.name;
  });
  return { aliases, shared: [...shared, start + " as default"] };
}

function replaceImport(code, fileName, packed) {
  const specifier = "./" + fileName;
  for (const quote of ['"', "'", "`"]) {
    const parts = code.split("import(" + quote + specifier + quote + ")");
    if (parts.length === 2) return parts.join(JSON.stringify(packed));
  }
  throw new Error("Expected a single editor import");
}

// Ship one file. Keep Creator compressed until the first editor opens.
export function inlineCreator() {
  return {
    name: "lyssna-inline-creator",
    apply(config, { command }) {
      return command === "build" && config.build?.lib?.entry === "src/plugin.tsx";
    },
    enforce: "post",
    async generateBundle(_, bundle) {
      const { entry, main, editor } = pluginChunks(bundle);
      const exports = this.parse(main.code).body.at(-1);
      const imports = this.parse(editor.code).body[0];
      const { aliases, shared } = sharedBindings(this.parse(entry.code).body, exports, imports);

      // Imports are hoisted. End with the shared import so the runtime can
      // append its own module URL as the last part of the editor Blob.
      const source = editor.code.slice(imports.end) + "\nimport{" + aliases.join(",") + "}from";
      const encoded = packWords([source], { limit: 384 });
      const packed = await packAsset(encoded);
      const body = replaceImport(main.code.slice(0, exports.start), editor.fileName, packed);
      entry.code = body + "export{" + shared.join(",") + "};";
      entry.imports = [];
      entry.dynamicImports = [];
      delete bundle[editor.fileName];
      delete bundle[main.fileName];
    },
  };
}
