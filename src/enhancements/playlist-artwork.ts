import { Spicetify } from "./compat";

const playlistImageCache = new Map<string, Promise<string | null>>();
const readyCovers = new Map<string, { source?: string; image: HTMLCanvasElement }>();

export function readyPlaylistCover(uri: string, source?: string) {
  const ready = readyCovers.get(uri);
  return ready && ready.source === source ? ready.image : undefined;
}

export function clearReadyCovers() {
  readyCovers.clear();
}

export async function warmPlaylistCover(uri: string, source: string | undefined, signal: AbortSignal) {
  if (readyCovers.size >= 512 && !readyCovers.has(uri)) return;
  const image = new Image(40, 40);
  image.fetchPriority = "low";
  const load = async (url: string) => {
    image.src = url;
    try { await image.decode(); return true; }
    catch { return false; }
  };
  if (!source || !await load(source)) {
    if (signal.aborted) return;
    const fallback = await getPlaylistImageFromGraphQL(uri) ?? getPlaylistImageSource(uri);
    if (signal.aborted || !fallback || fallback === source || !await load(fallback)) return;
  }
  // Keep a bounded set of menu-sized thumbnails, not full-resolution mosaics.
  if (signal.aborted) return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 40;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.drawImage(image, 0, 0, 40, 40);
  readyCovers.set(uri, { source, image: canvas });
}

export function getPlaylistImageSource(uri: string | null) {
  if (!uri) return null;

  const playlistId = uri.match(/^spotify:playlist:([A-Za-z0-9]+)$/)?.[1];
  if (!playlistId) return null;

  const playlistRowImage = document.querySelector<HTMLImageElement>(
    `[aria-labelledby*="spotify:playlist:${playlistId}"] img`
  );
  if (playlistRowImage?.src) return playlistRowImage.src;

  const playlistLink = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"))
    .find((link) => link.getAttribute("href")?.includes(`/playlist/${playlistId}`));
  return playlistLink?.querySelector<HTMLImageElement>("img")?.src ?? null;
}

export function getPlaylistImageFromGraphQL(uri: string) {
  const cached = playlistImageCache.get(uri);
  if (cached) return cached;

  const graphQl = Spicetify.GraphQL;
  const definition = graphQl?.Definitions?.fetchExtractedColorAndImageForPlaylistEntity;
  const pending = definition && typeof graphQl?.Request === "function"
    ? graphQl
        .Request(definition, { uri })
        .then((response) => response?.data?.playlistV2?.images?.items?.[0]?.sources?.[0]?.url ?? null)
        .catch(() => null)
    : Promise.resolve(null);
  playlistImageCache.set(uri, pending);
  void pending.then(image => {
    if (!image && playlistImageCache.get(uri) === pending) playlistImageCache.delete(uri);
  });
  return pending;
}
