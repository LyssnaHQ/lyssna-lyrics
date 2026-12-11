import { Spicetify } from "./compat";

const playlistImageCache = new Map<string, Promise<string | null>>();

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
