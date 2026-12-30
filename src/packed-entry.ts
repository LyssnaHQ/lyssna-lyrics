import decoderUrl from "../crates/expand-words/entry.wasm?url&inline";
import { expandSection } from "./expand-words";
import { decodeBase64, scriptUrl } from "./inline-assets";
import { nativeScript, scriptBytes } from "./script-stream";

// The build injects separate startup and lazy streams. The last startup
// section is a JSON table. Each end offset is exclusive.
type Part = [end: number, packedEnd: number];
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
// Concatenation preserves statement order. Keep the boundaries of
// the original export lists when reading the first half as one script.
function layout(parts: Part[]) {
  const cores = globalThis.navigator?.hardwareConcurrency;
  if (cores === 1) return [parts];
  if (cores === 2 && parts.length > 2) {
    const middle = parts.length >> 1;
    return [parts.slice(0, middle), parts.slice(middle)];
  }
  return parts.map(part => [part]);
}

let decoder: WebAssembly.Module | undefined;

// A download has the decoded length followed by a full script stream.
// Each simultaneous open gets its own history and output buffer.
function expandPanel(bytes: Uint8Array) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const size = header.getUint32(0, true);
  return reader(bytes.subarray(4), size).read(0, header.getUint32(4, true), size);
}

function reader(source: Uint8Array, capacity: number, dictionary?: Uint8Array) {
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
    return expandSection(fallback(end), from, end, size);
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
    return scriptUrl(header, bytes, links);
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
      panels = reader(decodeBase64(literal(__LYSSNA_PANEL_SCRIPT__)), size, dictionary);
      if (typeof WeakRef === "function") cached = new WeakRef(panels);
    }
    return panels.read(...parts[index]);
  };
}

// Each script ends in "export{...};". Line i (one-based) is the list of
// names consumed by the later modules selected by the bits of i. Read
// those lists before the next decode overwrites the shared buffer.
function sharedNames(bytes: Uint8Array, group: Part[], start: number, count: number) {
  const imports = Array<string>(count).fill("");
  if (!count) return imports;
  for (const [stop] of group) {
    const end = stop - start - 2;
    const from = bytes.lastIndexOf(123, end) + 1; // Opening brace
    const lists = new TextDecoder().decode(bytes.subarray(from, end)).split("\n");
    if (count === 1) imports[0] += lists.join("");
    else {
      for (const [i, names] of lists.entries()) {
        for (let j = 0; j < count; j++) if ((i + 1) & (1 << j)) imports[j] += names;
      }
    }
  }
  return imports;
}

// Native module namespaces have no prototype. Look up shared bindings
// directly, so the last part doesn't have to re-export every other part.
function resolver(sources: object[], urls: string[]) {
  return (name: string) => {
    for (let i = 0; i < sources.length; i++) if (name in sources[i]) return urls[i];
    throw new Error("Unknown binding " + name);
  };
}

async function load(assets: string, script: string) {
  const groups = layout(__LYSSNA_PARTS__);
  const ends = groups.map(group => group.at(-1)!);
  const [from, stop, size] = __LYSSNA_TABLE__;
  const largest = Math.max(size, ...ends.map(([end], i) => end - (ends[i - 1]?.[0] ?? 0)));
  const { read, vocabulary } = reader(decodeBase64(script), largest);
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
  const links = groups.map(() => "");
  try {
    for (const [i, group] of groups.entries()) {
      const [end, packedEnd] = group.at(-1)!;
      const bytes = read(packedStart, packedEnd, end - start);
      const names = sharedNames(bytes, group, start, groups.length - i - 1);
      const url = moduleUrl(bytes, links[i], start ? undefined : bindings);
      urls.push(url);
      // Static dependencies preserve evaluation order during parallel compilation.
      modules.push(import(/* @vite-ignore */ url));
      if (names.length) {
        const source = JSON.stringify(url);
        for (const [j, list] of names.entries())
          links[i + j + 1] += "import{" + list + "}from" + source + ";";
      }
      start = end;
      packedStart = packedEnd;
    }
    // Decode the last section while the browser compiles the scripts.
    bindings();
    // The module registry keeps these live bindings available to lazy
    // panels after the object URLs have been revoked.
    const entries = await Promise.all(modules);
    const entry = entries[0];
    entry.__panel.read = panelReader(vocabulary());
    if (import.meta.env.LYSSNA_PRIVATE_PANELS) entry.__panel.expand = expandPanel;
    entry.__panel.resolve = resolver(entries, urls);
    const startName = __LYSSNA_START__;
    return entries.find(module => startName in module)[startName];
  } finally {
    if (urls.length) Reflect.deleteProperty(globalThis, urls[0]);
    for (const url of urls) URL.revokeObjectURL(url);
  }
}

export default await load(literal(__LYSSNA_ASSETS__), literal(__LYSSNA_SCRIPT__));
