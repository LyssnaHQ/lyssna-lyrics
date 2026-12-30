import { bytesToHex } from "./hex";
import { hiddenBuildAsset } from "./hidden-builds";
import { decompress } from "./inline-assets";
import { panelFilename } from "./panel-source";

interface PanelReader {
  expand(bytes: Uint8Array): Uint8Array<ArrayBuffer>;
}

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
export function preloadHiddenPanel(descriptor: unknown) {
  // Private imports pair a table with the loader. The table starts with
  // "~" and the 64-digit digest. Embedded imports provide a function.
  if (!Array.isArray(descriptor)) return;
  const [source, reader] = descriptor as [string, PanelReader];
  const sha256 = source.slice(1, 65);
  let pending = download(sha256, "force-cache").catch(() => undefined);
  return async () => {
    // Avoid getting stuck on a damaged cache entry. Keep a verified copy
    // across failed Blob imports until the panel has opened successfully.
    const bytes = await pending ?? await download(sha256, "reload");
    pending = Promise.resolve(bytes);
    const data = await decompress(bytes).arrayBuffer();
    const body = reader.expand(new Uint8Array(data));
    return { body, table: source.slice(65) };
  };
}
