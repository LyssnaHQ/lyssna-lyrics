import { unpackText } from "./unpack-words";

// The build injects one compressed script and a small table of byte
// offsets and imports. Asset literals are already compressed.
type Part = [end: number, ...imports: string[]];
declare const __LYSSNA_ASSETS__: () => string;
declare const __LYSSNA_SCRIPT__: () => string;
declare const __LYSSNA_PARTS__: Part[];
declare const __LYSSNA_START__: string;

// Read directly from the module source when the build's literal is intact.
// Executing the getter would keep another copy in V8's bytecode constants.
// If a host rewrites the function, the normal getter still works.
function literal(read: () => string) {
  let source: string;
  try {
    source = String(read);
  } catch {
    return read();
  }
  const prefix = "()=>'";
  if (source.startsWith(prefix) && source.endsWith("'")) {
    const body = source.slice(prefix.length, -1);
    if (!body.includes("'") && !body.includes("\\")) return body;
  }
  return read();
}

// Compiling extra modules costs more than it saves on one or two cores.
// Concatenation preserves statement order. Only imports across the new
// boundary survive, and a binding may be used by both remaining parts.
function layout(parts: Part[], size: number): Part[] {
  const cores = globalThis.navigator?.hardwareConcurrency;
  if (cores === 1) return [[size]];
  if (cores !== 2 || parts.length < 3) return parts;
  const middle = parts.length >> 1;
  const imports = new Set<string>();
  for (const [, ...links] of parts.slice(middle))
    for (const names of links.slice(0, middle))
      for (const name of names.split(",")) if (name) imports.add(name);
  return [[parts[middle - 1][0]], [size, [...imports].join(",")]];
}

async function load(assets: string, script: string) {
  const bytes = await unpackText(script);
  const parts = layout(__LYSSNA_PARTS__, bytes.length);
  const urls: string[] = [];
  const modules = [];
  let start = 0;
  try {
    for (const [end, ...imports] of parts) {
      // Start each import immediately. Static dependencies keep evaluation
      // ordered while Chromium compiles the parts in parallel.
      let links = "";
      for (const [index, names] of imports.entries()) {
        const url = JSON.stringify(urls[index]);
        links += "import{" + names + "}from" + url + ";";
        if (urls.length === parts.length - 1) links += "export*from" + url + ";";
      }
      const blob = new Blob([start ? "" : assets, bytes.subarray(start, end), links],
        { type: "text/javascript" });
      const url = URL.createObjectURL(blob);
      urls.push(url);
      modules.push(import(/* @vite-ignore */ url));
      start = end;
    }
    // The module registry keeps these live bindings available to lazy
    // panels after the object URLs have been revoked.
    const entry = (await Promise.all(modules)).at(-1);
    entry.__panel.url = urls.at(-1);
    return entry[__LYSSNA_START__];
  } finally {
    for (const url of urls) URL.revokeObjectURL(url);
  }
}

export default await load(literal(__LYSSNA_ASSETS__), literal(__LYSSNA_SCRIPT__));
