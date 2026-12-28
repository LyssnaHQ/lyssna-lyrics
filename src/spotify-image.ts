import { isString } from "./value-types";

export function spotifyImageUrl(value: unknown, texture = false) {
  if (!isString(value) || value.length > 500) return;
  if (!texture) {
    const image = /^spotify:image:([a-f\d]+)$/i.exec(value)?.[1];
    if (image) return `https://i.scdn.co/image/${image}`;
    const mosaic = /^spotify:mosaic:((?:[a-f\d]{40}:?){3}[a-f\d]{40})$/i.exec(value)?.[1];
    if (mosaic) return `https://mosaic.scdn.co/640/${mosaic.replaceAll(":", "")}`;
  }
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return;
  if (texture ? url.hostname === "campaigns-service.spotifycdn.com"
    : url.hostname === "i.scdn.co" || url.hostname === "mosaic.scdn.co" ||
      (url.hostname === "pickasso.spotifycdn.com" && url.pathname.startsWith("/image/")) ||
      /^image-cdn-[a-z0-9-]+\.spotifycdn\.com$/.test(url.hostname)) {
    return url.href;
  }
}
