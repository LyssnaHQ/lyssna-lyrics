// Pin immutable files so older plugin versions can still load matching assets.
const revision = "fe28904945d344699f731659cbc868f16b31a377";
const repo = "LyssnaHQ/lyssna-lyrics";
export const pluginAsset = (path: string, ref = revision) => `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;
export function pluginUrls(path: string, ref = revision) {
  return [pluginAsset(path, ref), `https://cdn.jsdelivr.net/gh/${repo}@${ref}/${path}`];
}

export function assetLoader(path: string, integrity: string, ref = revision) {
  return downloadFrom(path, integrity, pluginUrls(path, ref));
}

export function npmAssetLoader(path: string, integrity: string) {
  return downloadFrom(path, integrity, [`https://cdn.jsdelivr.net/npm/${path}`, `https://unpkg.com/${path}`]);
}

function downloadFrom(path: string, integrity: string, urls: string[]) {
  let pending: Promise<ArrayBuffer> | undefined;
  async function download() {
    for (const url of urls) {
      try {
        const response = await fetch(url, {
          integrity, cache: "force-cache", credentials: "omit", referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) return await response.arrayBuffer();
      } catch { /* Try the mirror. */ }
    }
    pending = undefined;
    throw new Error(`Could not load ${path}`);
  }
  return () => pending ??= download();
}
