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

// The first module also parses the asset literals and starts the reading
// table decoder. Give it less script work than the remaining three.
function partition(nodes, boundaries) {
  const bias = 96 * 1024;
  const size = nodes.at(-1).end;
  const starts = [0];
  for (let i = 1; i < 4; i++) {
    const target = (size + bias) * i / 4 - bias;
    const distance = j => Math.abs(nodes[j].start - target);
    const best = boundaries.reduce((a, b) => distance(a) < distance(b) ? a : b, 0);
    if (best > starts.at(-1)) starts.push(best);
  }
  return starts.map((start, index) => ({
    start, index, end: starts[index + 1] ?? nodes.length,
    exports: new Set(), imports: Array.from({ length: index }, () => new Set()),
  }));
}

async function print(context, source, mangle) {
  const result = await minify("entry.mjs", source, {
    module: true, compress: false, codegen: { asciiOnly: true }, mangle,
  });
  if (result.errors.length) throw new Error(result.errors[0].message);
  return { code: result.code, nodes: context.parse(result.code).body };
}

export async function splitEntry(context, source, assets, header, bindings) {
  // Let the minifier resolve nested scopes. Only the analysis copy gets
  // distinct names for shadowing locals. Never ship its debug names.
  const [{ code, nodes }, analysis] = await Promise.all([
    print(context, source, false),
    print(context, source, { toplevel: false, debug: true }),
  ]);
  const names = declarations(nodes, assets);
  const checked = declarations(analysis.nodes, assets);
  if (nodes.length !== analysis.nodes.length || nodes.some((n, i) => n.type !== analysis.nodes[i].type) ||
      names.size !== checked.size || [...names].some(([name, i]) => checked.get(name) !== i))
    throw new Error("Entry scope analysis changed top-level statements");

  const { uses, boundaries } = references(analysis.nodes, names);
  const parts = partition(nodes, boundaries);
  function owner(name) {
    const index = names.get(name);
    if (index === undefined) throw new Error("Unknown entry binding " + name);
    return parts.find(part => index < part.end);
  }
  for (const name of [...bindings.shared, bindings.start, "__panel"]) owner(name).exports.add(name);

  for (const part of parts) {
    for (let i = part.start; i < part.end; i++) {
      for (const name of uses[i]) {
        const from = owner(name);
        if (from === part) continue;
        from.exports.add(name);
        part.imports[from.index].add(name);
      }
    }
  }

  return parts.map(part => {
    const body = code.slice(nodes[part.start].start, nodes[part.end - 1].end);
    const script = body + ";export{" + [...part.exports].join(",") + "};";
    const imports = part.imports.map(set => [...set].join(","));
    // Substitute local module IDs for the Blob URLs that only exist at runtime.
    const links = imports.map((keys, i) => 'import{' + keys + '}from"' + i + '";');
    context.parse((part.index ? "" : header) + script + links.join(""));
    return { script, imports };
  });
}
