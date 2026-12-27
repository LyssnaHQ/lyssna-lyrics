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

// Inject replaces every reference, so list only methods used exclusively
// as direct calls. The wrappers look up the receiver after evaluating the
// arguments. Never list optional APIs or methods used as callback values.
const hostCalls = {
  window: "addEventListener removeEventListener dispatchEvent setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame",
  document: "createElement querySelector querySelectorAll getElementById addEventListener removeEventListener",
  Date: "now parse",
  performance: "now",
  URL: "createObjectURL revokeObjectURL parse",
  AbortSignal: "timeout any",
  sessionStorage: "getItem setItem removeItem",
  crypto: "randomUUID",
};

const globals = [
  "decodeURIComponent", "BigInt", "PointerEvent", "XMLSerializer", "DOMRect", "Path2D", "Image",
  // The main page stays the same for the lifetime of the plugin. Local
  // window and document parameters (including popouts) still take priority.
  "window", "document",
  "Uint8Array", "Float32Array", "Float64Array", "Uint16Array", "Uint32Array",
  "Int32Array", "Int16Array", "ArrayBuffer", "DataView",
  "Error", "TypeError", "RangeError", "RegExp", "String", "Number", "Boolean",
  "Map", "Set", "WeakMap", "WeakSet", "WeakRef", "Promise", "Symbol", "Array", "Object",
  "encodeURIComponent", "parseInt", "parseFloat",
  // Standard constructors from the plugin's own window. Explicit
  // view.Element and similar popout references keep their own realm.
  "AbortController", "URLSearchParams", "TextDecoder", "TextEncoder", "DOMParser", "Blob",
  "CustomEvent", "MouseEvent", "Event", "Element", "HTMLElement", "DOMException",
  "ResizeObserver", "MutationObserver",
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

  for (const [owner, names] of Object.entries(hostCalls)) {
    for (const name of names.split(" ")) {
      const alias = `lyssnaHost_${owner}_${name}`;
      const method = `${owner}.${name}`;
      inject[method] = [id, alias];
      bindings.push(`export const ${alias} = (...args) => globalThis.${method}(...args);`);
    }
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
