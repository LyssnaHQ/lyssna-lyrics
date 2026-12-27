// Pin immutable files so older plugin versions can still load matching assets.
const revision = "fe28904945d344699f731659cbc868f16b31a377";
const repo = "LyssnaHQ/lyssna-lyrics";
export const pluginAsset = (path: string, ref = revision) => `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;
export const pluginCdn = (path: string, ref = revision) => `https://cdn.jsdelivr.net/gh/${repo}@${ref}/${path}`;

export function assetLoader(path: string, integrity: string, source: "repo" | "npm" | "master" = "repo") {
  const ref = source === "master" ? "master" : revision;
  const urls = source === "npm"
    ? [`https://cdn.jsdelivr.net/npm/${path}`, `https://unpkg.com/${path}`]
    : [pluginAsset(path, ref), pluginCdn(path, ref)];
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
