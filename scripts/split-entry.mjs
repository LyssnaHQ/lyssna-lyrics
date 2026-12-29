import { linkPanel, panelImports } from "../src/panel-source.ts";
import { minify, Visitor } from "vite";

// Destructuring is legal in declarations, assignments and loop targets.
// Assigning a property mutates an object, not the binding that holds it.
function patternNames(node, visit) {
  if (!node) return;
  switch (node.type) {
    case "Identifier": return visit(node.name);
    case "MemberExpression": return;
    case "RestElement": return patternNames(node.argument, visit);
    case "AssignmentPattern": return patternNames(node.left, visit);
    case "ArrayPattern":
      for (const element of node.elements) patternNames(element, visit);
      return;
    case "ObjectPattern":
      for (const property of node.properties) patternNames(property.value ?? property, visit);
      return;
    default: throw new Error("Unsupported binding " + node.type);
  }
}

function declarations(body, assets) {
  const names = new Map();
  function declare(name, index) {
    if (names.has(name) || name === "then" || name.startsWith("slot_"))
      throw new Error("Unexpected entry binding " + name);
    names.set(name, index);
  }
  for (const name of assets) declare(name, 0);
  for (const [i, node] of body.entries()) {
    if (node.type === "VariableDeclaration") {
      for (const { id } of node.declarations) patternNames(id, name => declare(name, i));
    } else if (node.id) declare(node.id.name, i);
  }
  return names;
}

// A part may import a live binding from an earlier part. Keep forward
// references and writes with their declarations so the graph stays acyclic
// and no module ever assigns to one of its imports.
function references(nodes, names) {
  const uses = nodes.map(() => new Set());
  const through = nodes.map((_, i) => i);
  const keys = new WeakSet();
  let current;
  function property(node) {
    if (!node.computed && !node.shorthand) keys.add(node.key);
  }
  function write(node) {
    patternNames(node, name => {
      const owner = names.get(name);
      if (owner !== undefined) through[owner] = Math.max(through[owner], current);
    });
  }
  function loop(node) {
    if (node.left.type !== "VariableDeclaration") write(node.left);
  }
  const visitor = new Visitor({
    Property: property,
    PropertyDefinition: property,
    MethodDefinition: property,
    MemberExpression(node) {
      if (!node.computed) keys.add(node.property);
    },
    Identifier(node) {
      const owner = names.get(node.name);
      if (owner === undefined || keys.has(node)) return;
      if (owner < current) uses[current].add(node.name);
      if (owner > current) through[current] = Math.max(through[current], owner);
    },
    AssignmentExpression(node) { write(node.left); },
    UpdateExpression(node) { write(node.argument); },
    ForInStatement: loop,
    ForOfStatement: loop,
  });
  for (current = 0; current < nodes.length; current++)
    visitor.visit({ type: "Program", sourceType: "module", body: [nodes[current]] });

  let last = 0;
  const boundaries = [];
  for (let i = 0; i < nodes.length; i++) {
    if (last < i) boundaries.push(i);
    last = Math.max(last, through[i]);
  }
  return { uses, boundaries };
}

// Aim for equal script lengths. This also balances the two halves
// when the loader joins adjacent modules on a two-core machine.
function partition(nodes, boundaries, count) {
  const start = nodes[0].start;
  const size = nodes.at(-1).end - start;
  const starts = [0];
  for (let i = 1; i < count; i++) {
    const target = start + size * i / count;
    const distance = j => Math.abs(nodes[j].start - target);
    const best = boundaries.reduce((a, b) => distance(a) < distance(b) ? a : b, 0);
    if (best > starts.at(-1)) starts.push(best);
  }
  return starts.map((start, index) => ({
    start, index, end: starts[index + 1] ?? nodes.length,
    exports: new Set(), shared: new Set(), imports: new Set(),
  }));
}

async function print(context, source, mangle) {
  const result = await minify("entry.mjs", source, {
    module: true, compress: false, codegen: { asciiOnly: true }, mangle,
  });
  if (result.errors.length) throw new Error(result.errors[0].message);
  return { code: result.code, nodes: context.parse(result.code).body };
}

function linkParts(nodes, analysis, assets, exports, count, imports = []) {
  const names = declarations(nodes, assets);
  const checked = declarations(analysis, assets);
  if (nodes.length !== analysis.length || nodes.some((n, i) => n.type !== analysis[i].type) ||
      names.size !== checked.size || [...names].some(([name, i]) => checked.get(name) !== i))
    throw new Error("Entry scope analysis changed top-level statements");

  for (const name of imports) names.set(name, -1);
  const { uses, boundaries } = references(analysis, names);
  // Panel exports belong to the last module, even with data after them.
  const firstExport = nodes.findIndex(node => node.type === "ExportNamedDeclaration");
  const cuts = firstExport < 0 ? boundaries : boundaries.filter(i => i <= firstExport);
  const parts = partition(nodes, cuts, count);
  function owner(name) {
    const index = names.get(name);
    if (index === undefined) throw new Error("Unknown entry binding " + name);
    return parts.find(part => index < part.end);
  }
  for (const name of exports) owner(name).exports.add(name);

  for (const part of parts) {
    for (let i = part.start; i < part.end; i++) {
      for (const name of uses[i]) {
        const from = names.get(name) === -1 ? undefined : owner(name);
        if (from === part) continue;
        part.imports.add(name);
        from?.shared.add(name);
      }
    }
  }
  return parts;
}

function destinations(name, parts) {
  return parts.reduce((bits, part) => part.imports.has(name) ? bits | (1 << part.index) : bits, 0);
}

// Most minified names in a group have the same one-letter suffix.
// Store that suffix once and keep only each distinct first letter.
function compactNames(names, parts) {
  const groups = new Map();
  for (const name of names) {
    const suffix = destinations(name, parts).toString(16) + name.slice(1);
    groups.set(suffix, (groups.get(suffix) ?? "") + name[0]);
  }
  return Array.from(groups, ([suffix, letters]) => suffix + "=" + letters).join(",");
}

// Keep cached panel bodies byte-for-byte identical. Only the plugin needs
// to know where to cut and which names to pass between modules.
export async function splitPanel(context, body, bindings) {
  const header = panelImports(bindings);
  const source = header + body;
  const [entry, ...nodes] = context.parse(source).body;
  const aliases = entry.specifiers.map(spec => spec.local.name);
  const analysis = await print(context, source, { toplevel: false, debug: true });
  const count = body.length > 240_000 ? 4 : 2;
  const parts = linkParts(nodes, analysis.nodes.slice(1), [], [], count, aliases);
  const width = parts.length > 2 ? 4 : 2;
  const masks = Buffer.alloc(Math.ceil(aliases.length * width / 8));
  for (const [i, name] of aliases.entries()) {
    const bits = destinations(name, parts);
    if (!bits) throw new Error("Unreferenced panel alias " + name);
    masks[i * width >> 3] |= bits << (i * width & 7);
  }
  let table = bindings + ":" + masks.toString("base64");
  for (const part of parts.slice(0, -1)) {
    const end = nodes[part.end].start - header.length;
    table += "#" + Buffer.byteLength(body.slice(0, end)) + ":" + compactNames(part.shared, parts);
  }

  // Compile the same byte ranges and imports used by the browser.
  const panel = { body: Buffer.from(body), table };
  const urls = [];
  linkPanel(panel, urls, (bytes, links) => {
    const { imports, shared } = parts[urls.length];
    const code = context.parse(bytes.toString() + links).body;
    const used = code.filter(node => node.type === "ImportDeclaration")
      .flatMap(node => node.specifiers.map(spec => spec.local.name));
    if (used.length !== imports.size || used.some(name => !imports.has(name)))
      throw new Error("Panel imports changed during packing");
    if (urls.length < parts.length - 1) {
      const exported = code.at(-1).specifiers;
      if (exported.length !== shared.size || exported.some(spec => !shared.has(spec.exported.name)))
        throw new Error("Panel exports changed during packing");
    }
    return String(urls.length);
  }, () => "entry", 4);
  if (urls.length !== parts.length) throw new Error("Missing panel part");
  return table;
}

// Minifiers usually advance the first letter before changing the suffix.
// Keep similar runs together in the compressed export lists.
function bySuffix(a, b) {
  const left = a.slice(1), right = b.slice(1);
  return left < right ? -1 : left > right ? 1 : a < b ? -1 : a > b ? 1 : 0;
}

export async function splitEntry(context, source, assets, header, bindings) {
  // Let the minifier resolve nested scopes. Only the analysis copy gets
  // distinct names for shadowing locals. Never ship its debug names.
  const [{ code, nodes }, analysis] = await Promise.all([
    print(context, source, false),
    print(context, source, { toplevel: false, debug: true }),
  ]);
  const exports = [...bindings.shared, bindings.start, "__panel"];
  const parts = linkParts(nodes, analysis.nodes, assets, exports, 4);
  return parts.map(part => {
    const body = code.slice(nodes[part.start].start, nodes[part.end - 1].end);
    // Group shared exports by the later modules that use them. A newline
    // separates groups without adding any JS to the generated modules.
    const other = [...part.exports].filter(name => !part.shared.has(name));
    const next = part.index + 1;
    const groups = Array((1 << (parts.length - next)) - 1).fill("");
    for (const name of [...part.shared].sort(bySuffix)) {
      const mask = destinations(name, parts) >> next;
      groups[mask - 1] += name + ",";
    }
    const script = body + ";export{" + other.sort(bySuffix).join(",") + "};export{" + groups.join("\n") + "};";
    const imports = 'import{' + [...part.imports].join(",") + '}from"x";';
    context.parse((part.index ? "" : header) + script + imports);
    return script;
  });
}