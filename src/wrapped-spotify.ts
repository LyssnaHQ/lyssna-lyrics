import { lyssnaRequest, spotifyWrappedPath } from "./lyssna-api";
import { spotifyAccessToken } from "./spotify-media";
import { parseWrapped, type Wrapped } from "./wrapped-data";

export async function loadSpotifyWrapped(signal: AbortSignal): Promise<Wrapped> {
  const token = await spotifyAccessToken().catch(() => undefined);
  signal.throwIfAborted();
  if (!token) throw new Error("Sign in to Spotify to load your Wrapped.");

  async function request(token: string) {
    const response = await lyssnaRequest(spotifyWrappedPath, {
      body: { spotify_access_token: token },
      waitForInstall: true,
      signal,
    }).catch(() => undefined);
    signal.throwIfAborted();
    if (response?.ok) return { wrapped: parseSpotifyWrapped(await response.text()) };
    const body = await response?.json().catch(() => undefined) as { error?: string } | undefined;
    return { status: response?.status, error: body?.error, retryAfter: response?.headers.get("Retry-After") };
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
  if (result.status === 429) {
    const seconds = Number(result.retryAfter);
    const minutes = Math.ceil(seconds / 60);
    throw new Error(minutes > 0 ? `Try loading Wrapped again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`
      : "Too many Wrapped lookups. Try again in a few minutes.");
  }
  throw new Error("Wrapped couldn’t load from Spotify right now. Try again or open a Wrapped file.");
}

function parseSpotifyWrapped(raw: string) {
  try { return parseWrapped(raw); }
  catch { throw new Error("Spotify returned a Wrapped recap that Lyssna couldn’t open."); }
}
