import { createHash } from "node:crypto";
import { Visitor } from "vite";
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

// Keep multilingual data and SVGs in the same gzip stream as the
// script, outside the ASCII word dictionary.
function panelData(context, chunk) {
  const data = [];
  const names = new Set();
  for (const id of chunk.moduleIds) {
    const table = context.getModuleInfo(id)?.meta.lyssnaPanelData;
    if (!table) continue;
    if (!chunk.code.includes(table.name)) throw new Error("Missing panel data reference " + table.name);
    if (names.has(table.name)) throw new Error("Duplicate panel data name " + table.name);
    names.add(table.name);
    data.push("\nfunction " + table.name + "(){return " + JSON.stringify(table.value) + "}");
  }
  return data;
}

async function packPanel(chunk, [imports, first], bindings, emit, data) {
  if (imports?.type !== "ImportDeclaration" || imports.source.value !== bindings.source)
    throw new Error("Unexpected panel linkage");

  const sections = panelSections(chunk.code, imports.end, first);
  const table = importTable(imports.specifiers, bindings);
  // Add one tier for long scripts and another for a large stylesheet.
  const tiers = Number(sections.at(-1).length > 100 * 1024) + sections.length - 1;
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

function staticText(node) {
  if (node.type === "Literal") return node.value;
  if (node.type === "TemplateLiteral" && !node.expressions.length) return node.quasis[0].value.cooked;
}

// A compressed string can evict the preceding JavaScript from the HTTP
// compressor's window. Put the gzip payloads together before the script.
// The short references to private downloads stay at their call sites.
function inlinePayloads(code, ast, end, panels) {
  const data = [];
  const script = [];
  let start = 0;

  function replace(node, value) {
    if (node.start < start || node.end > end) throw new Error("Overlapping embedded data");
    script.push(code.slice(start, node.start), value);
    start = node.end;
  }

  function embed(node, value) {
    // Both the declaration and each reference must be free of shadowing.
    let name = "_$" + data.length;
    while (code.includes(name)) name += "$";
    data.push(name + "=" + JSON.stringify(value));
    replace(node, name);
  }

  function asset(node) {
    if (node.end - node.start < 16_384) return;
    const value = staticText(node);
    if (typeof value === "string" && value.startsWith("H4sI")) embed(node, value);
  }

  new Visitor({
    VariableDeclarator(node) {
      if (node.init) asset(node.init);
    },
    CallExpression(node) {
      if (node.arguments.length === 1) asset(node.arguments[0]);
    },
    ImportExpression(node) {
      const path = staticText(node.source);
      if (path === undefined) return; // Runtime Blob import.
      const packed = panels.get(path);
      if (!packed) throw new Error("Unexpected panel import for " + path);
      panels.delete(path);
      if (packed.startsWith("~")) replace(node, JSON.stringify(packed));
      else embed(node, packed);
    },
  }).visit(ast);
  if (panels.size) throw new Error("Missing panel import for " + panels.keys().next().value);
  script.push(code.slice(start, end));
  return (data.length ? "const " + data.join(",") + ";" : "") + script.join("");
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
      const ast = this.parse(main.code);
      const exports = ast.body.at(-1);
      const bindings = pluginBindings(this.parse(entry.code).body, exports);
      if (split && panelData(this, main).length) throw new Error("Unexpected panel data in the main plugin");
      const emit = split ? file => this.emitFile(file) : undefined;
      const packed = await Promise.all(panels.map(panel =>
        packPanel(panel, this.parse(panel.code).body, bindings, emit, split ? panelData(this, panel) : [])));
      const imports = new Map(panels.map((panel, i) => ["./" + panel.fileName, packed[i]]));
      const body = inlinePayloads(main.code, ast, exports.start, imports);
      for (const panel of panels) delete bundle[panel.fileName];
      const shared = [...bindings.shared, bindings.start + " as default"];
      entry.code = body + "export{" + shared.join(",") + "};";
      entry.imports = [];
      entry.dynamicImports = [];
      delete bundle[main.fileName];
    },
  };
}
