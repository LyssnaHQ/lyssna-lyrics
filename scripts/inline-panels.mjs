import { createHash } from "node:crypto";
import { Visitor } from "vite";
import { packBytes } from "./pack-asset.mjs";
import { alphabet, bindingName, panelFilename, panelImports } from "../src/panel-source.ts";
import { packWords } from "./pack-words.mjs";
import { splitPanel } from "./split-entry.mjs";
import { packEntry } from "./pack-entry.mjs";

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

// Sort imports by their local name. Only gaps need an explicit local index.
function importTable(specifiers, bindings) {
  const pairs = specifiers.map(item => {
    const name = bindings.names.get(item.imported?.name);
    if (!name || name === "then") throw new Error("Invalid panel binding");
    return { name, local: item.local.name, code: bindingCode(item.local.name) };
  }).sort((a, b) => a.code - b.code);
  let table = "", next = 0;
  for (const { name, code } of pairs) {
    bindings.shared.add(name);
    if (code !== next) table += "!" + alphabet[code >> 6] + alphabet[code & 63];
    table += name.padEnd(2);
    next = code + 1;
  }
  const expected = pairs.map(({ name, local }) => name + " as " + local + ",").join("");
  if (panelImports(table) !== "\nimport{" + expected + '}from"entry";')
    throw new Error("Compressed panel bindings changed");
  return table;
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

// Group a large leading stylesheet with its smaller companion sheets.
// Keep their byte frequencies separate from the rest of the script.
function panelSections(code, start, first) {
  let end = start;
  for (const { init } of first?.declarations ?? []) {
    const minimum = end === start ? 16_384 : 4_096;
    if (!init || init.end - init.start <= minimum || typeof staticText(init) !== "string") break;
    end = init.end;
  }
  return end === start ? [code.slice(start)] : [code.slice(start, end), code.slice(end)];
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

async function packPanel(context, chunk, bindings, emit, data) {
  const [imports, first] = context.parse(chunk.code).body;
  if (imports?.type !== "ImportDeclaration" || imports.source.value !== bindings.source)
    throw new Error("Unexpected panel linkage");

  const body = chunk.code.slice(imports.end) + data.join("");
  const aliases = importTable(imports.specifiers, bindings);
  const table = await splitPanel(context, body, aliases);
  const settings = chunk.exports.includes("SettingsPanel");
  if (!emit || settings) return { settings, bytes: Buffer.from(body + "\0" + table) };

  // Cached panels store their imports in the main plugin. The import
  // table can change with every build even when the body is identical.
  const sections = panelSections(chunk.code, imports.end, first);
  const tiers = Number(sections.at(-1).length > 100 * 1024) + sections.length - 1;
  const limit = [157, 416, 669][tiers];
  const options = { end: sections.length, limit };
  sections.push(...data);
  const bytes = await packBytes(packWords(sections, options));
  const sha256 = digest(bytes);
  emit({ type: "asset", fileName: panelFilename(sha256), source: bytes });
  return "~" + sha256 + table;
}

function staticText(node) {
  if (node.type === "Literal") return node.value;
  if (node.type === "TemplateLiteral" && !node.expressions.length) return node.quasis[0].value.cooked;
}

// Group the embedded payloads and keep panel imports near their exports.
function inlinePayloads(code, ast, end, panels) {
  if (code.includes("__panel")) throw new Error("Reserved panel name in entry");
  const data = [];
  const edits = [];
  const embedded = [];
  let linked = false;

  function replace({ start, end }, value) {
    edits.push({ start, end, value });
  }

  function embed(node, value) {
    // Both the declaration and each reference must be free of shadowing.
    let name = "_$" + data.length;
    while (code.includes(name)) name += "$";
    const binding = [name, value];
    const cached = value.startsWith("~");
    if (cached) data.unshift(binding);
    else data.push(binding);
    // The loader installs the expander after the startup modules evaluate.
    // Pass its container now so a panel can start downloading immediately.
    replace(node, cached ? "[" + name + ",__panel]" : name);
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
    // Resolve each import to the startup module that declared it.
    MetaProperty(node) {
      if (node.meta.name !== "import") return;
      if (linked || code.slice(node.start, node.end + 8) !== "import.meta.resolve")
        throw new Error("Unexpected import.meta in entry");
      linked = true;
      replace(node, "__panel");
    },
    ImportExpression(node) {
      const path = staticText(node.source);
      if (path === undefined) return; // Runtime Blob import.
      const packed = panels.get(path);
      if (!packed) throw new Error("Unexpected panel import for " + path);
      panels.delete(path);
      if (typeof packed !== "string") {
        replace(node, "()=>__panel.read(" + embedded.length + ")");
        embedded.push(packed);
      } else embed(node, packed);
    },
  }).visit(ast);
  if (panels.size) throw new Error("Missing panel import for " + panels.keys().next().value);
  if (!linked) throw new Error("Missing panel resolver");
  data.push(["__panel", {}]);

  // Apply edits in source order, preserving the code between payloads.
  const script = [];
  let start = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    if (edit.start < start || edit.end > end) throw new Error("Overlapping plugin edits");
    script.push(code.slice(start, edit.start), edit.value);
    start = edit.end;
  }
  script.push(code.slice(start, end));
  return { data, embedded, source: script.join("") };
}

// Standard builds ship one file. Each panel stays compressed until it opens.
export function inlinePanels(table) {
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
        packPanel(this, panel, bindings, emit, split ? panelData(this, panel) : [])));
      const imports = new Map(panels.map((panel, i) => ["./" + panel.fileName, packed[i]]));
      const body = inlinePayloads(main.code, ast, exports.start, imports);
      for (const panel of panels) delete bundle[panel.fileName];
      entry.code = await packEntry(this, body, bindings, table, split);
      entry.imports = [];
      entry.dynamicImports = [];
      delete bundle[main.fileName];
    },
  };
}
