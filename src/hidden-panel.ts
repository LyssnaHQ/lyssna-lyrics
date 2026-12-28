import { expandWords } from "./expand-words";
import { bytesToHex } from "./hex";
import { hiddenBuildAsset } from "./hidden-builds";
import { decodeBase64, decompress } from "./inline-assets";
import { panelFilename, panelSource } from "./panel-source";

async function download(sha256: string, cache: RequestCache) {
  const url = hiddenBuildAsset(panelFilename(sha256));
  if (!url) throw new Error("Missing private build key");
  const response = await fetch(url, {
    cache, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Panel unavailable");
  const bytes = await response.arrayBuffer();
  if (bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))) !== sha256)
    throw new Error("Panel digest mismatch");
  return bytes;
}

// Start warming the browser cache without blocking plugin startup. Keep
// the verified bytes compressed until first use. Retry failed downloads on open.
export function preloadHiddenPanel(source: unknown) {
  // The private build prepends "~" and the 64-digit digest to the import
  // table. Ordinary embedded panels start with their gzip header.
  if (typeof source !== "string" || source[0] !== "~") return;
  const sha256 = source.slice(1, 65);
  let pending = download(sha256, "force-cache").catch(() => undefined);
  return async () => {
    // Avoid getting stuck on a damaged cache entry. Keep a verified copy
    // across failed Blob imports until the panel has opened successfully.
    const bytes = await pending ?? await download(sha256, "reload");
    pending = Promise.resolve(bytes);
    const body = expandWords(new Uint8Array(await decompress(bytes).arrayBuffer()));
    const { imports } = panelSource(decodeBase64(source.slice(65)));
    return { body, imports };
  };
}
