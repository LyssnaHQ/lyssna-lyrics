import decoderUrl from "../crates/expand-words/entry.wasm?url&inline";
import { expandWords } from "./expand-words";
import { decodeBase64 } from "./inline-assets";
import { nativeScript, scriptBytes } from "./script-stream";

// The build injects one compressed script and a small table of byte
// offsets and imports. Asset literals are already compressed.
type Part = [end: number, packedEnd: number, ...imports: string[]];
declare const __LYSSNA_ASSETS__: () => string;
declare const __LYSSNA_SCRIPT__: () => string;
declare const __LYSSNA_PARTS__: Part[];
declare const __LYSSNA_BINDINGS__: string;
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
function layout(parts: Part[]): Part[] {
  const cores = globalThis.navigator?.hardwareConcurrency;
  const [end, packedEnd] = parts[parts.length - 1];
  if (cores === 1) return [[end, packedEnd]];
  if (cores !== 2 || parts.length < 3) return parts;
  const middle = parts.length >> 1;
  const imports = new Set<string>();
  for (const [, , ...links] of parts.slice(middle))
    for (const names of links.slice(0, middle))
      for (const name of names.split(",")) if (name) imports.add(name);
  const [split, packedSplit] = parts[middle - 1];
  return [[split, packedSplit], [end, packedEnd, [...imports].join(",")]];
}

function reader(script: string, parts: Part[]) {
  const source = decodeBase64(script);
  let native: ReturnType<typeof nativeScript> | undefined;
  let fallback: ReturnType<typeof scriptBytes> | undefined;
  return (from: number, end: number, size: number) => {
    if (!fallback) {
      try {
        if (!native) {
          const module = new WebAssembly.Module(decodeBase64(decoderUrl.split(",")[1]));
          const largest = Math.max(...parts.map(([stop], i) => stop - (parts[i - 1]?.[0] ?? 0)));
          native = nativeScript(module, source, largest);
        }
        return native(from, end, size);
      } catch {
        // A host may block Wasm or reject SIMD. Replay from the start
        // to recover history, even if an earlier module already loaded.
        fallback = scriptBytes(source);
      }
    }
    return expandWords(fallback(end), { from, end, size });
  };
}

// Pass the assets to the first import without copying large strings into
// its source. The fresh Blob URL identifies this import even during reloads.
// Restricted globals can still use the original inline declarations.
function moduleUrl(bytes: Uint8Array<ArrayBuffer>, links: string, assets?: string) {
  function create(header: string) {
    return URL.createObjectURL(new Blob([header, bytes, links], { type: "text/javascript" }));
  }
  if (!assets) return create("");
  const prefix = __LYSSNA_BINDINGS__;
  const url = create(prefix + "globalThis[import.meta.url];");
  try {
    Object.defineProperty(globalThis, url, { value: JSON.parse(assets), configurable: true });
    return url;
  } catch {
    URL.revokeObjectURL(url);
    return create(prefix + assets + ";");
  }
}

async function load(assets: string, script: string) {
  const parts = layout(__LYSSNA_PARTS__);
  const read = reader(script, parts);
  const urls: string[] = [];
  const modules = [];
  let start = 0, packedStart = 0;
  try {
    for (const [end, packedEnd, ...imports] of parts) {
      // Start each import immediately. Static dependencies keep evaluation
      // ordered while Chromium compiles the parts in parallel.
      let links = "";
      for (const [index, names] of imports.entries()) {
        const url = JSON.stringify(urls[index]);
        links += "import{" + names + "}from" + url + ";";
        if (urls.length === parts.length - 1) links += "export*from" + url + ";";
      }
      const bytes = read(packedStart, packedEnd, end - start);
      const url = moduleUrl(bytes, links, start ? undefined : assets);
      urls.push(url);
      modules.push(import(/* @vite-ignore */ url));
      start = end;
      packedStart = packedEnd;
    }
    // The module registry keeps these live bindings available to lazy
    // panels after the object URLs have been revoked.
    const entry = (await Promise.all(modules)).at(-1);
    entry.__panel.url = urls.at(-1);
    return entry[__LYSSNA_START__];
  } finally {
    if (urls.length) Reflect.deleteProperty(globalThis, urls[0]);
    for (const url of urls) URL.revokeObjectURL(url);
  }
}

export default await load(literal(__LYSSNA_ASSETS__), literal(__LYSSNA_SCRIPT__));
