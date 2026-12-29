import dataUrl from "../crates/expand-words/expand-words.wasm?url&inline";
import { expandNative, expandWords } from "./expand-words";
import { decodeBase64, decompress } from "./inline-assets";

let decoder: Promise<WebAssembly.Module | null> | undefined;

async function compileDecoder() {
  try {
    return await WebAssembly.compile(decodeBase64(dataUrl.split(",")[1]));
  } catch {
    return null;
  }
}

export async function unpackText(source: string | ArrayBuffer) {
  // Compile once while the browser inflates the first stream. Older
  // hosts and restrictive CSPs can still use the build-time decoder.
  const ready = decoder ??= compileDecoder();
  const data = typeof source === "string" ? decodeBase64(source) : source;
  const bytes = new Uint8Array(await decompress(data).arrayBuffer());
  const module = await ready;
  if (module) {
    try {
      return expandNative(module, bytes);
    } catch {
      decoder = Promise.resolve(null);
    }
  }
  return expandWords(bytes);
}
