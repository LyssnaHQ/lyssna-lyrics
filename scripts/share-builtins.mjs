// Bind frequently used standard functions once in the main bundle. Only
// include members that don't depend on a receiver. Keep clock reads and
// host APIs dynamic, and let the compiler handle shadowed names.
const builtins = {
  Math: "max min round abs floor ceil sin cos sqrt exp hypot fround PI log10 log2 log imul",
  Number: "isFinite isSafeInteger isInteger",
  Array: "isArray",
  Object: "keys entries fromEntries hasOwn values",
  JSON: "stringify parse",
};

const globals = [
  "Uint8Array", "Float32Array", "Float64Array", "Uint16Array", "Uint32Array",
  "Int32Array", "Int16Array", "ArrayBuffer", "DataView",
  "Error", "TypeError", "RangeError", "RegExp", "String", "Number", "Boolean",
  "Map", "Set", "WeakMap", "WeakSet", "Promise", "Symbol", "Array", "Object",
  "encodeURIComponent", "parseInt", "parseFloat",
];

export function shareBuiltins() {
  const id = "virtual:lyssna-builtins";
  const inject = {};
  const aliases = globals.map(name => {
    const alias = `lyssna${name}`;
    inject[name] = [id, alias];
    return `${name}: ${alias}`;
  });
  const bindings = [`export const { ${aliases.join(", ")} } = globalThis;`];
  for (const [owner, names] of Object.entries(builtins)) {
    const members = names.split(" ").map(name => {
      const alias = `lyssna${owner}_${name}`;
      inject[`${owner}.${name}`] = [id, alias];
      return `${name}: ${alias}`;
    });
    bindings.push(`export const { ${members.join(", ")} } = ${owner};`);
  }

  return {
    name: "lyssna-share-builtins",
    apply: "build",
    config({ build }) {
      if (build?.lib?.entry === "src/plugin.tsx") {
        return { build: { rolldownOptions: { transform: { inject } } } };
      }
    },
    resolveId(source) {
      if (source === id) return "\0" + id;
    },
    load(source) {
      if (source === "\0" + id) return bindings.join("\n");
    },
  };
}
