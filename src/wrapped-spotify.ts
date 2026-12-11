import { lyssnaRequest, lyssnaResponseError, retryAfterMs, spotifyWrappedPath } from "./lyssna-api";
import { fetchSpotifyMedia, spotifyAccessToken } from "./spotify-media";
import { getPlaylistImageFromGraphQL, getPlaylistImageSource } from "./enhancements/playlist-artwork";
import { Spicetify } from "./enhancements/compat";
import type { Host } from "./host";
import { within } from "./remote-lyrics";
import { parseWrapped, wrappedImage, type Wrapped } from "./wrapped-data";

let wrappedRetryAt = 0;

export async function wrappedPlaylistCover(uri: string, host: Host, failed: readonly string[] = [], metadataImage?: string) {
  const usable = (value: unknown) => {
    const image = wrappedImage(value);
    return image && !failed.includes(image) ? image : undefined;
  };
  const metadata = metadataImage ?? (await within(Spicetify.Platform?.PlaylistAPI?.getMetadata?.(uri), 2500))?.images?.[0]?.url;
  const cover = usable(metadata) ?? usable(getPlaylistImageSource(uri)) ?? usable(await within(getPlaylistImageFromGraphQL(uri), 2500)) ??
    usable(await within(host.lookupPlaylistCover(uri), 4000));
  if (!cover) return;

  // Spotify's custom playlist art uses da84 for the thumbnail and bebb for the larger image.
  const larger = cover.replace(/\/image\/ab67706c0000da84(?=[a-f\d]{24}(?:[?#]|$))/i, "/image/ab67706c0000bebb");
  if (larger === cover || failed.includes(larger)) return cover;
  const image = new Image();
  image.src = larger;
  const loaded = await within(image.decode().then(() => image.naturalWidth > 300), 2500);
  return loaded ? larger : cover;
}

function wrappedRateLimit() {
  const minutes = Math.max(1, Math.ceil((wrappedRetryAt - Date.now()) / 60_000));
  return new Error(`Wrapped lookups are paused after HTTP 429 (WRAPPED_BACKOFF). Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`);
}

export async function spotifyWrappedAvailability(signal: AbortSignal): Promise<boolean | undefined> {
  const response = await fetchSpotifyMedia("/campaigns-service/v1/campaigns/wrapped/consumer/eligible",
    AbortSignal.any([signal, AbortSignal.timeout(5_000)]));
  if (response.status === 404 || response.status === 410) return false;
  if (!response.ok) return;
  const data = await response.json() as { is_eligible?: unknown } | null;
  if (typeof data?.is_eligible === "boolean") return data.is_eligible;
}

export async function loadSpotifyWrapped(signal: AbortSignal): Promise<Wrapped> {
  signal.throwIfAborted();
  if (Date.now() < wrappedRetryAt) throw wrappedRateLimit();
  const token = await spotifyAccessToken().catch(() => undefined);
  signal.throwIfAborted();
  if (!token) throw new Error("Sign in to Spotify to load your Wrapped.");

  async function request(token: string) {
    const response = await lyssnaRequest(spotifyWrappedPath, {
      body: { spotify_access_token: token },
      waitForInstall: true,
      reportUnavailable: true,
      signal,
    });
    signal.throwIfAborted();
    if (response?.ok) {
      const raw = await response.text();
      signal.throwIfAborted();
      return { wrapped: parseSpotifyWrapped(raw) };
    }
    const body = await response?.json().catch(() => undefined) as { error?: string } | undefined;
    return { response, error: body?.error };
  }

  let result = await request(token);
  if (result.error === "spotify_token_rejected") {
    const refreshed = await spotifyAccessToken(true).catch(() => undefined);
    signal.throwIfAborted();
    if (refreshed && refreshed !== token) result = await request(refreshed);
  }
  if (result.wrapped) return result.wrapped;
  if (result.error === "wrapped_unavailable") throw new Error("Spotify has no Wrapped stories for this account.");
  if (result.error === "spotify_token_rejected" || result.error === "bad_spotify_token") {
    throw new Error("Spotify couldn’t verify your session. Sign in again and try loading Wrapped.");
  }
  if (result.response?.status === 429) {
    wrappedRetryAt = Math.max(wrappedRetryAt, Date.now() + Math.max(1_000, retryAfterMs(result.response.headers.get("Retry-After")) ?? 60_000));
  }
  if (result.response) throw await lyssnaResponseError(result.response, "load Wrapped", result.error);
  throw new Error("Spotify didn’t return your recap. Try again in a moment.");
}

function parseSpotifyWrapped(raw: string) {
  try { return parseWrapped(raw); }
  catch { throw new Error("Spotify returned a Wrapped recap that Lyssna couldn’t open."); }
}
