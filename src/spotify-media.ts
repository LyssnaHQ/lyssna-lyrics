import { onAbort } from "./listen";

type Token = { accessToken?: string };
type AuthorizationState = { token?: Token };
type TokenProvider = { getToken(options?: { forceRefresh?: boolean }): Promise<Token | null> };
type Platform = {
  AuthorizationAPI?: { getState?(): AuthorizationState; _state?: AuthorizationState; _tokenProvider?: TokenProvider };
  Registry?: { resolve?(key: symbol): TokenProvider | undefined };
  Session?: Token;
  version?: string;
  PlatformData?: { app_platform?: string };
};

function spotifyPlatform() {
  const { Spicetify, SpotiKit } = globalThis as { Spicetify?: { Platform?: Platform }; SpotiKit?: { Platform?: Platform } };
  return Spicetify?.Platform ?? SpotiKit?.Platform;
}

export async function spotifyAccessToken(forceRefresh = false, platform = spotifyPlatform(), signal?: AbortSignal) {
  signal?.throwIfAborted();
  const authorization = platform?.AuthorizationAPI;
  if (!forceRefresh) {
    const token = authorization?.getState?.()?.token?.accessToken
      ?? authorization?._state?.token?.accessToken ?? platform?.Session?.accessToken;
    if (token) return token;
  }
  let provider = authorization?._tokenProvider;
  if (!provider) {
    try { provider = platform?.Registry?.resolve?.(Symbol.for("TokenProvider")); }
    catch { /* Older clients expose the token through Session. */ }
  }
  if (!provider) return;
  // A host token request can outlive the media deadline before fetch starts.
  const request = provider.getToken(forceRefresh ? { forceRefresh: true } : undefined);
  if (!signal) return (await request)?.accessToken;
  const token = await new Promise<Token | null>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    const done = onAbort(signal, abort);
    if (signal.aborted) abort();
    Promise.resolve(request).then(resolve, reject).then(done);
  });
  return token?.accessToken;
}

export async function fetchSpotifyMedia(path: string | ((authenticated: boolean) => string), signal: AbortSignal,
  priority?: () => RequestPriority) {
  const platform = spotifyPlatform();
  const request = (token?: string) => {
    const headers = new Headers({ Accept: "application/json" });
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (platform?.version) headers.set("Spotify-App-Version", platform.version);
    if (platform?.PlatformData?.app_platform) headers.set("App-Platform", platform.PlatformData.app_platform);
    return fetch(`https://spclient.wg.spotify.com${typeof path === "function" ? path(!!token) : path}`,
      { headers, signal, redirect: "error", credentials: "omit", priority: priority?.() });
  };
  const token = await spotifyAccessToken(false, platform, signal);
  let response = await request(token);
  if (response.status === 401 && token) {
    const refreshed = await spotifyAccessToken(true, platform, signal);
    if (refreshed && refreshed !== token) response = await request(refreshed);
  }
  return response;
}
