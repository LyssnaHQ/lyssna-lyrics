import * as bindings from "./lyric_engine.js";
import packed from "./lyric_engine.wasm?gzip";
import { inflate } from "../../inline-assets";

// Lyssna Desktop's lyric engine at 679211d. Spotify's extension hosts can
// deny WebAssembly, so the existing JavaScript path remains available.
export const lyricEngine = await (async () => {
  try {
    const module = await WebAssembly.compile(await inflate(packed).arrayBuffer());
    bindings.initSync({ module });
    return bindings;
  } catch { return undefined; }
})();
