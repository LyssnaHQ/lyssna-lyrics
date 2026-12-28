import { createHash } from "node:crypto";
import { packAsset, packBytes } from "./pack-asset.mjs";
import { alphabet, bindingName, panelFilename, panelSource } from "../src/panel-source.ts";
import { packWords } from "./pack-words.mjs";

// Keep static imports and modules shared by several lazy panels in the
// plugin. Each panel then imports from one stable module URL.
function pluginGroup(id, context) {
  const pending = [id];
  const visited = new Set();
  let panel;
  while (pending.length) {
    const next = pending.pop();
    if (visited.has(next)) continue;
    visited.add(next);
    const info = context.getModuleInfo(next);
    if (!info) continue;
    // Store asset indexes in the plugin. Renumbering the table then
    // changes only the plugin, keeping cached panel bodies reusable.
    if (info.isEntry || info.meta.lyssnaAsset) return "main";
    if (info.dynamicImporters.length) {
      if (panel && panel !== next) return "main";
      panel = next;
    }
    pending.push(...info.importers);
  }
  return null;
}

// Rolldown emits a small facade, the main module and one chunk per panel.
// Reject anything that would need a second file or nested dynamic import.
function pluginChunks(bundle) {
  const chunks = Object.values(bundle).filter(file => file.type === "chunk");
  const entry = chunks.find(chunk => chunk.isEntry);
  const main = bundle[entry?.imports[0]];
  const panels = main?.dynamicImports.map(file => bundle[file]);
  if (!entry || !main || !panels.length || chunks.length !== panels.length + 2 ||
      entry.imports.length !== 1 || entry.dynamicImports.length || main.imports.length ||
      panels.some(chunk => !chunk || chunk.imports.length !== 1 ||
        chunk.imports[0] !== main.fileName || chunk.dynamicImports.length || chunk.exports.includes("then")))
    throw new Error("Expected one plugin entry and standalone panels");
  return { entry, main, panels };
}

// Native ES module imports keep mutable bindings live, including
// diagnostics enabled after a panel opens.
function pluginBindings(facade, exports) {
  if (facade.length !== 1 || facade[0].type !== "ExportNamedDeclaration" ||
      facade[0].specifiers.length !== 1 || facade[0].specifiers[0].exported.name !== "default" ||
      exports?.type !== "ExportNamedDeclaration")
    throw new Error("Unexpected plugin linkage");
  const names = new Map(exports.specifiers.map(item => [item.exported.name, item.local.name]));
  const start = names.get(facade[0].specifiers[0].local.name);
  if (!start) throw new Error("Missing plugin entry");
  return { names, start, source: facade[0].source?.value, shared: new Set() };
}

function bindingCode(name) {
  const code = alphabet.indexOf(name[0]) + (name.length === 1 ? 0 : 54 * (1 + alphabet.indexOf(name[1])));
  if (code < 0 || code >= 4096 || bindingName(code) !== name)
    throw new Error("Unexpected minified binding " + name);
  return code;
}

// Sort by the panel's local names. The low 12 bits name the plugin export.
// The high four bits count skipped locals. 15 resets the local position.
function importTable(specifiers, bindings) {
  const pairs = specifiers.map(item => {
    const name = bindings.names.get(item.imported?.name);
    if (!name || name === "then") throw new Error("Invalid panel binding");
    bindings.shared.add(name);
    return { name, local: item.local.name, code: bindingCode(item.local.name) };
  }).sort((a, b) => a.code - b.code);
  const table = Buffer.alloc(pairs.length * 4 + 2);
  let used = 0, next = 0;
  for (const { name, code } of pairs) {
    if (code - next >= 15) {
      used = table.writeUInt16LE(0xf000 | code, used);
      next = code;
    }
    used = table.writeUInt16LE((code - next) << 12 | bindingCode(name), used);
    next = code + 1;
  }
  table.writeUInt16LE(used, used);
  const bytes = table.subarray(0, used + 2);
  const expected = pairs.map(({ name, local }) => name + " as " + local + ",").join("");
  if (panelSource(bytes).imports !== "\nimport{" + expected + "}from")
    throw new Error("Compressed panel bindings changed");
  return bytes;
}

const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// Only publish assets referenced by the final plugin. Fail before changing
// the private manifest if the bundler omitted or transformed one.
export function hiddenPanels(output, bundle) {
  const digests = new Set([...bundle.matchAll(/"~([a-f0-9]{64})/g)].map(match => match[1]));
  if (!digests.size) throw new Error("Missing private panels");
  return Array.from(digests, sha256 => {
    const filename = panelFilename(sha256);
    const file = output.find(entry => entry.type === "asset" && entry.fileName === filename);
    if (!file || digest(file.source) !== sha256) throw new Error("Invalid private panel " + filename);
    return { filename, bytes: Buffer.from(file.source) };
  });
}

// A large leading stylesheet has different byte frequencies from the
// script. Give it a separate block in the same gzip stream.
function panelSections(code, start, first) {
  const value = first?.declarations?.[0]?.init;
  if ((value?.type === "TemplateLiteral" || value?.type === "Literal") && value.end - value.start > 16_384)
    return [code.slice(start, value.end), code.slice(value.end)];
  return [code.slice(start)];
}

// Emit a hoisted function after the script. Keep multilingual data
// in the same gzip stream, outside the ASCII word dictionary.
function panelData(context, chunk) {
  const data = [];
  for (const id of chunk.moduleIds) {
    const table = context.getModuleInfo(id)?.meta.lyssnaPanelData;
    if (!table) continue;
    if (!chunk.code.includes(table.name)) throw new Error("Missing panel table reference");
    data.push("\nfunction " + table.name + "(){return " + JSON.stringify(table.groups) + "}");
  }
  return data;
}

async function packPanel(chunk, [imports, first], bindings, emit, data) {
  if (imports?.type !== "ImportDeclaration" || imports.source.value !== bindings.source)
    throw new Error("Unexpected panel linkage");

  const sections = panelSections(chunk.code, imports.end, first);
  const table = importTable(imports.specifiers, bindings);
  // Add one tier for long scripts and another for a large stylesheet.
  const tiers = Number(sections.at(-1).length > 150_000) + sections.length - 1;
  const limit = [157, 416, 669][tiers];
  const options = { end: sections.length, limit, script: true };
  sections.push(...data);
  // Keep Settings and build selection in the main download. A panel's
  // import table can change with every build even when its body is identical.
  if (emit && !chunk.exports.includes("SettingsPanel")) {
    const bytes = await packBytes(packWords(sections, options));
    const sha256 = digest(bytes);
    emit({ type: "asset", fileName: panelFilename(sha256), source: bytes });
    return "~" + sha256 + table.toString("base64");
  }
  return packAsset(packWords([...sections, table], options));
}

function replaceImport(code, fileName, packed) {
  const specifier = "./" + fileName;
  for (const quote of ['"', "'", "`"]) {
    const parts = code.split("import(" + quote + specifier + quote + ")");
    if (parts.length === 2) return parts.join(JSON.stringify(packed));
  }
  throw new Error("Expected a single panel import for " + fileName);
}

// Standard builds ship one file. Each panel stays compressed until it opens.
export function inlinePanels() {
  let split = false;
  return {
    name: "lyssna-inline-panels",
    apply(config, { command }) {
      return command === "build" && config.build?.lib?.entry === "src/plugin.tsx";
    },
    enforce: "post",
    // Only the main plugin has panels. Keep alternate Vite entries (Beat
    // Saber, seasonal effects and workers) as standalone modules.
    config() {
      const groups = [{ name: pluginGroup, debugName: "panels", includeDependenciesRecursively: true }];
      // Let the panel minifier see stable import names. A new export in
      // another panel would otherwise renumber existing imports and change
      // the cached bytes. The import table still uses minified local names.
      const output = { minifyInternalExports: false, codeSplitting: { groups } };
      return { build: { rolldownOptions: { output } } };
    },
    configResolved(config) {
      split = config.define?.["import.meta.env.LYSSNA_PRIVATE_PANELS"] === "true";
    },
    async generateBundle(_, bundle) {
      const { entry, main, panels } = pluginChunks(bundle);
      const exports = this.parse(main.code).body.at(-1);
      const bindings = pluginBindings(this.parse(entry.code).body, exports);
      if (split && panelData(this, main).length) throw new Error("Unexpected panel data in the main plugin");
      const emit = split ? file => this.emitFile(file) : undefined;
      const packed = await Promise.all(panels.map(panel =>
        packPanel(panel, this.parse(panel.code).body, bindings, emit, split ? panelData(this, panel) : [])));
      let body = main.code.slice(0, exports.start);
      for (const [index, panel] of panels.entries()) {
        body = replaceImport(body, panel.fileName, packed[index]);
        delete bundle[panel.fileName];
      }
      const shared = [...bindings.shared, bindings.start + " as default"];
      entry.code = body + "export{" + shared.join(",") + "};";
      entry.imports = [];
      entry.dynamicImports = [];
      delete bundle[main.fileName];
    },
  };
}
