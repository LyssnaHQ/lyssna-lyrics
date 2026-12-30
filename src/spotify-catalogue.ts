import { within } from "./request-timeout";
import { isString } from "./value-types";
import { createRequestCache } from "./request-cache";
import { catalogueId, catalogueTrack } from "./spotify-song";
import type { SpotifyGraph, SpotifyHttp, TtmlTrack } from "./host";
import { retryAfterMs } from "./retry-after";
import { normalizeIsrc, spotifyTrackMetadata } from "./spotify-track-metadata";

export type CatalogueArtists = { items?: { profile?: { name?: string } }[] };

export function catalogueArtists(artists?: CatalogueArtists) {
  if (!artists?.items) return;
  const names: { name: string }[] = [];
  for (const { profile } of artists.items) {
    if (profile?.name) names.push({ name: profile.name });
  }
  return names;
}

function isTtmlTrack(value: unknown): value is TtmlTrack {
  const track = value as Partial<TtmlTrack> | null;
  return !!track && isString(track.uri) && catalogueTrack.test(track.uri) &&
    isString(track.name) && Array.isArray(track.artists);
}

// Keep a normal miss for five minutes. A timed-out host request should
// be eligible again when recording retries its metadata lookup.
const webTracks = createRequestCache<TtmlTrack | null | undefined>(128, track => track ? 30 : track === null ? 5 : 0.5);
let trackRetryAt = 0;

function trackRequests(spotifyWeb: SpotifyHttp | undefined) {
  function requestTracks(id: string): Promise<TtmlTrack | undefined>;
  function requestTracks(ids: string[]): Promise<unknown[] | undefined>;
  async function requestTracks(ids: string | string[]): Promise<TtmlTrack | unknown[] | undefined> {
    if (!spotifyWeb || Date.now() < trackRetryAt) return;
    const batch = Array.isArray(ids);
    const path = batch ? "?ids=" + ids.join(",") : "/" + ids;
    // The host can reject with an HTTP error or resolve with Spotify's error body.
    type Failure = { status?: number; headers?: Headers & Record<string, string> };
    const result = await spotifyWeb.get("https://api.spotify.com/v1/tracks" + path).catch(error => error) as
      (Failure & { error?: Failure; response?: Failure; message?: string; tracks?: unknown[] }) | undefined;
    const status = Number(result?.error?.status ?? result?.status ?? result?.response?.status);
    if (status === 429 || /\b429\b|too many requests/i.test(result?.message ?? String(result))) {
      const headers = result?.headers ?? result?.response?.headers;
      const retry = headers?.get?.("Retry-After") ?? headers?.["retry-after"] ?? headers?.["Retry-After"];
      const wait = retryAfterMs(String(retry ?? "")) ?? 0;
      trackRetryAt = Math.max(trackRetryAt, Date.now() + Math.max(60_000, wait));
      return;
    }
    const track = isTtmlTrack(result) ? result : undefined;
    const tracks = Array.isArray(result?.tracks) ? result.tracks : undefined;
    // Some host versions discard the HTTP status entirely.
    if (!status && !track && !tracks) trackRetryAt = Math.max(trackRetryAt, Date.now() + 15_000);
    return batch ? tracks : track;
  }
  function lookupWebTrack(id: string) {
    const cached = webTracks.get(id);
    if (cached) return cached;
    if (!catalogueId.test(id) || Date.now() < trackRetryAt) return;
    return webTracks.set(id, within(requestTracks(id).then(track => track ?? null), 8_000));
  }
  return { requestTracks, lookupWebTrack };
}

// A recording identified by track ID or ISRC needs no search or album APIs.
export function recordingCatalogue(spotifyWeb: SpotifyHttp | undefined, { lookupWebTrack } = trackRequests(spotifyWeb)) {
  return {
    async lookupIsrc(id: string, known?: string) {
      return normalizeIsrc(known) ?? (await spotifyTrackMetadata(id))?.external_ids?.isrc
        ?? normalizeIsrc((await lookupWebTrack(id))?.external_ids?.isrc);
    },
    spotifyLyrics(id: string) {
      if (!spotifyWeb || !catalogueId.test(id)) return;
      return spotifyWeb.get(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}?format=json&vocalRemoval=false&market=from_token`);
    },
  };
}

export function createCatalogue(spotifyWeb: SpotifyHttp | undefined, graph: SpotifyGraph) {
  const requests = trackRequests(spotifyWeb);
  async function lookupTrack(id: string) {
    const track = await requests.lookupWebTrack(id);
    if (track) return track;
    const native = await spotifyTrackMetadata(id);
    return isTtmlTrack(native) ? native : undefined;
  }

  return {
    ...recordingCatalogue(spotifyWeb, requests),
    async searchTracks(query: string, limit = 6) {
      if (!spotifyWeb) throw new Error("Spotify search is unavailable.");
      const params = new URLSearchParams({ q: query, type: "track", limit: String(limit) });
      const result = await spotifyWeb.get(`https://api.spotify.com/v1/search?${params}`) as { tracks?: { items?: unknown[] } };
      if (!Array.isArray(result?.tracks?.items)) throw new Error("Spotify search is unavailable.");
      const tracks = new Map<string, TtmlTrack>();
      for (const track of result.tracks.items) if (isTtmlTrack(track)) tracks.set(track.uri, track);
      return [...tracks.values()];
    },
    async albumTracks(uri: string) {
      const { definitions, request } = graph();
      const definition = definitions?.queryAlbumTracks;
      if (!definition || !request) throw new Error("Spotify album lookup is unavailable.");
      const tracks: TtmlTrack[] = [];
      const limit = 50;
      for (let offset = 0; offset < 250; offset += limit) {
        const result = await request(definition, { uri, offset, limit, locale: "" });
        const page = result.data?.albumUnion?.tracksV2;
        if (!Array.isArray(page?.items)) throw new Error("Spotify couldn’t read the tracks on this album.");
        for (const { track } of page.items) {
          if (!track?.uri || !track.name || !catalogueTrack.test(track.uri)) continue;
          const artists = catalogueArtists(track.artists) ?? [];
          tracks.push({ uri: track.uri, name: track.name, artists, duration_ms: track.duration?.totalMilliseconds });
        }
        if (page.items.length < limit || (page.totalCount !== undefined && offset + limit >= page.totalCount)) return tracks;
      }
      throw new Error("This album has too many tracks to match at once. Enter a track link instead.");
    },
    lookupTrack,
    async lookupTracks(ids: string[]) {
      if (!spotifyWeb || !ids.length || ids.length > 50 || ids.some(id => !catalogueId.test(id))) return;
      const tracks = await within(requests.requestTracks(ids), 8_000);
      if (tracks?.length === ids.length)
        return tracks.map(track => isTtmlTrack(track) ? track : undefined);
    },
  };
}
