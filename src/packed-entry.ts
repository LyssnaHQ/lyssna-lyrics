import decoderUrl from "../crates/expand-words/entry.wasm?url&inline";
import { expandWords } from "./expand-words";
import { decodeBase64 } from "./inline-assets";
import { nativeScript, scriptBytes } from "./script-stream";

// The build injects separate startup and lazy streams. Each module has
// byte offsets and imports. The last startup section is a JSON table.
type Part = [end: number, packedEnd: number, ...imports: string[]];
declare const __LYSSNA_ASSETS__: () => string;
declare const __LYSSNA_SCRIPT__: () => string;
declare const __LYSSNA_TABLE__: [from: number, end: number, size: number];
declare const __LYSSNA_PANEL_SCRIPT__: () => string;
declare const __LYSSNA_DICTIONARY__: number;
declare const __LYSSNA_PANELS__: [number, number, number][];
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

let decoder: WebAssembly.Module | undefined;

function reader(script: string, capacity: number, dictionary?: Uint8Array) {
  const source = decodeBase64(script);
  let native: ReturnType<typeof nativeScript> | undefined;
  let fallback: ReturnType<typeof scriptBytes> | undefined;
  function read(from: number, end: number, size: number) {
    if (!fallback) {
      try {
        if (!native) {
          const module = decoder ??= new WebAssembly.Module(decodeBase64(decoderUrl.split(",")[1]));
          native = nativeScript(module, source, capacity, dictionary);
        }
        return native.read(from, end, size);
      } catch {
        // A host may block Wasm or reject SIMD. Replay from the start
        // to recover history, even if an earlier module already loaded.
        fallback = scriptBytes(source, dictionary);
      }
    }
    return expandWords(fallback(end), { from, end, size });
  }
  // Copy only the dictionary once startup has finished. Keeping the full
  // word buffer would also keep the decoder's linear memory alive.
  function vocabulary() {
    const words = fallback ? fallback(0) : native!.words;
    return words.slice(0, __LYSSNA_DICTIONARY__);
  }
  return { read, vocabulary };
}

// Pass the assets to the first import without copying large strings into
// its source. The fresh Blob URL identifies this import even during reloads.
// Restricted globals can still use the original inline declarations.
function moduleUrl(bytes: Uint8Array<ArrayBuffer>, links: string, assets?: () => unknown[]) {
  function create(header: string) {
    return URL.createObjectURL(new Blob([header, bytes, links], { type: "text/javascript" }));
  }
  if (!assets) return create("");
  const prefix = __LYSSNA_BINDINGS__;
  const url = create(prefix + "globalThis[import.meta.url];");
  try {
    Object.defineProperty(globalThis, url, { get: assets, configurable: true });
    return url;
  } catch {
    URL.revokeObjectURL(url);
    // Reading the table can reuse the first module's Wasm buffer.
    // Parse the data as JSON even when included in the script.
    bytes = bytes.slice();
    const json = JSON.stringify(assets());
    return create(prefix + "JSON.parse(" + JSON.stringify(json) + ");");
  }
}

// A second panel may open while the decoder still has the first one's
// history. The module cache only needs the compiled panels after that.
function panelReader(dictionary: Uint8Array) {
  let cached: WeakRef<ReturnType<typeof reader>> | undefined;
  return (index: number) => {
    const parts = __LYSSNA_PANELS__;
    let panels = cached?.deref();
    if (!panels) {
      const size = Math.max(...parts.map(part => part[2]));
      panels = reader(literal(__LYSSNA_PANEL_SCRIPT__), size, dictionary);
      if (typeof WeakRef === "function") cached = new WeakRef(panels);
    }
    return panels.read(...parts[index]);
  };
}

async function load(assets: string, script: string) {
  const parts = layout(__LYSSNA_PARTS__);
  const [from, stop, size] = __LYSSNA_TABLE__;
  const largest = Math.max(size, ...parts.map(([end], i) => end - (parts[i - 1]?.[0] ?? 0)));
  const { read, vocabulary } = reader(script, largest);
  // A host that blocks the temporary property needs the table early.
  // Both readers keep their history for the remaining script reads.
  let values: unknown[] | undefined;
  function bindings() {
    if (values) return values;
    const table = new TextDecoder().decode(read(from, stop, size));
    values = [...JSON.parse(assets), JSON.parse(table)];
    return values;
  }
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
      const url = moduleUrl(bytes, links, start ? undefined : bindings);
      urls.push(url);
      modules.push(import(/* @vite-ignore */ url));
      start = end;
      packedStart = packedEnd;
    }
    // Decode the last section while the browser compiles the scripts.
    bindings();
    // The module registry keeps these live bindings available to lazy
    // panels after the object URLs have been revoked.
    const entry = (await Promise.all(modules)).at(-1);
    entry.__panel.read = panelReader(vocabulary());
    entry.__panel.url = urls.at(-1);
    return entry[__LYSSNA_START__];
  } finally {
    if (urls.length) Reflect.deleteProperty(globalThis, urls[0]);
    for (const url of urls) URL.revokeObjectURL(url);
  }
}

export default await load(literal(__LYSSNA_ASSETS__), literal(__LYSSNA_SCRIPT__));
