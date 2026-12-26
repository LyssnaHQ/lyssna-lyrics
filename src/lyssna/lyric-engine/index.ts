import { bindEngine } from "./bindings";
import packed from "./lyric_engine.wasm?gzip";
import { inflate } from "../../inline-assets";

// Lyssna Desktop's lyric engine at 679211d. Spotify's extension hosts can
// deny WebAssembly, so the existing JavaScript path remains available.
export const lyricEngine = await (async () => {
  try {
    const source = inflate(packed);
    source.headers.set("Content-Type", "application/wasm");
    const module = WebAssembly.compileStreaming
      ? await WebAssembly.compileStreaming(source)
      : await WebAssembly.compile(await source.arrayBuffer());
    return bindEngine(module);
  } catch { return undefined; }
})();
