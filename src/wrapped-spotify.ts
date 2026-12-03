import { lyssnaRequest, spotifyWrappedPath } from "./lyssna-api";
import { fetchSpotifyMedia, spotifyAccessToken } from "./spotify-media";
import { parseWrapped, type Wrapped } from "./wrapped-data";
import { readStoredWrapped, saveStoredWrapped } from "./wrapped-storage";

export async function spotifyWrappedAvailability(signal: AbortSignal): Promise<boolean | undefined> {
  const response = await fetchSpotifyMedia("/campaigns-service/v1/campaigns/wrapped/consumer/eligible",
    AbortSignal.any([signal, AbortSignal.timeout(5_000)]));
  if (response.status === 404 || response.status === 410) return false;
  if (!response.ok) return;
  const data = await response.json() as { is_eligible?: unknown } | null;
  if (typeof data?.is_eligible === "boolean") return data.is_eligible;
}

export async function loadSpotifyWrapped(account: string | undefined, signal: AbortSignal): Promise<Wrapped> {
  const cached = account ? await readStoredWrapped(account).catch(() => undefined) : undefined;
  signal.throwIfAborted();
  if (cached) {
    try { return parseWrapped(cached); }
    catch { /* A stale or unreadable recap can be replaced with a fresh one. */ }
  }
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
    if (response?.ok) {
      const raw = await response.text();
      signal.throwIfAborted();
      return { wrapped: parseSpotifyWrapped(raw), raw };
    }
    const body = await response?.json().catch(() => undefined) as { error?: string } | undefined;
    return { status: response?.status, error: body?.error, retryAfter: response?.headers.get("Retry-After") };
  }

  let result = await request(token);
  if (result.error === "spotify_token_rejected") {
    const refreshed = await spotifyAccessToken(true).catch(() => undefined);
    signal.throwIfAborted();
    if (refreshed && refreshed !== token) result = await request(refreshed);
  }
  if (result.wrapped) {
    if (account) await saveStoredWrapped(account, result.raw).catch(() => {});
    return result.wrapped;
  }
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
  throw new Error("Spotify didn’t return your recap. Try again in a moment.");
}

function parseSpotifyWrapped(raw: string) {
  try { return parseWrapped(raw); }
  catch { throw new Error("Spotify returned a Wrapped recap that Lyssna couldn’t open."); }
}
