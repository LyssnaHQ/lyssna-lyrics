import { Visitor } from "vite";

// Refer to frequently repeated property names through local constants.
// obj[key]() still looks up the original method and calls it on obj.
// Avoid short and infrequent names where the extra bindings cost more.
export function shareProperties(code, ast, replace) {
  const used = new Set();
  const members = new Map();
  new Visitor({
    Identifier(node) {
      used.add(node.name);
    },
    MemberExpression(node) {
      if (node.computed || node.property.type !== "Identifier") return;
      const { name, start, end } = node.property;
      if (name.length < 11 || code[start - 1] !== "." || code.slice(start, end) !== name) return;
      if (!members.has(name)) members.set(name, []);
      // Preserve the whole optional chain operator in obj?.[key].
      members.get(name).push({ start: node.optional ? start : start - 1, end });
    },
  }).visit(ast);

  const frequent = [...members].filter(([, sites]) => sites.length >= 15);
  frequent.sort((a, b) => b[1].length - a[1].length);
  const bindings = [];
  // Never shadow a global or collide with a nested parameter. A digit
  // also rules out keywords. Stop when no short bindings remain.
  for (const letter of "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ$_") {
    for (let i = 0; i < 10; i++) {
      if (bindings.length === frequent.length) return bindings;
      const key = letter + i;
      if (used.has(key)) continue;
      const [name, sites] = frequent[bindings.length];
      bindings.push(key + "=" + JSON.stringify(name));
      for (const site of sites) replace(site, "[" + key + "]");
    }
  }
  return bindings;
}
