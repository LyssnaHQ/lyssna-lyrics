import { isNumber, isString } from "./value-types";
import { ignoreFailure } from "./ignore-failure";
import { safeAvatarUrl } from "./avatar-url";
import type { Host } from "./host";
import { within } from "./request-timeout";
import { normalizeIsrc } from "./spotify-track-metadata";

const site = "https://unison.betterlyrics.org";
const keyIdPattern = /^[a-f\d]{64}$/i;
const handlePattern = /^[A-Za-z0-9_]{3,20}$/;
const videoIdPattern = /^[\w-]{11}$/;

export function unisonProfileUrl(keyId: string, handle?: string) {
  return handle && handlePattern.test(handle) ? `${site}/u/${handle}`
    : `${site}/curator/${encodeURIComponent(keyId)}`;
}

export function unisonSongUrl(videoId: string) {
  return `${site}/song/${encodeURIComponent(videoId)}`;
}

async function readPublicData<T>(path: string, signal: AbortSignal): Promise<T | undefined> {
  const response = await fetch(site + path, { credentials: "omit", referrerPolicy: "no-referrer", signal });
  if (!response.ok) return;
  const result = await response.json() as { success?: boolean; data?: T } | null;
  if (result?.success === true) return result.data;
}

function publicText(value: unknown) {
  return isString(value) ? value.trim() || undefined : undefined;
}

function count(value: unknown) {
  return isNumber(value) && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export async function readUnisonProfile(keyId: string, signal: AbortSignal) {
  if (!keyIdPattern.test(keyId)) return;
  const data = await readPublicData<{
    keyId?: unknown; displayName?: unknown; handle?: unknown; avatarUrl?: unknown; banner?: { artworkUrl?: unknown };
    ranked?: boolean; community?: boolean; rank?: unknown; tier?: unknown; level?: unknown; badgeCount?: unknown;
    submissionCount?: unknown; totalUpvotes?: unknown; featured?: { key?: unknown; name?: unknown; tier?: unknown }[];
    xp?: unknown; xpFloor?: unknown; xpForNext?: unknown;
  }>(`/leaderboard/users/${keyId}`, signal);
  if (data?.keyId !== keyId) return;
  const handle = publicText(data.handle);
  const xp = count(data.xp);
  const floor = count(data.xpFloor);
  const next = count(data.xpForNext);
  const nextLevel = xp !== undefined && floor !== undefined && next !== undefined && next > floor && xp < next
    ? { progress: Math.max(0, xp - floor), target: next - floor, remaining: next - xp } : undefined;
  const badges = Array.isArray(data.featured) ? data.featured.slice(0, 5).flatMap(badge => {
    const key = publicText(badge?.key);
    const name = publicText(badge?.name);
    if (!key || !/^[a-z0-9-]+$/.test(key) || !name) return [];
    const tier = count(badge.tier);
    const image = `${site}/badges/${key}/image.svg?variant=color&bg=none&v=2${tier ? `&tier=${tier}` : ""}`;
    return [{ key, name, image }];
  }) : [];
  return {
    handle: handle && handlePattern.test(handle) ? handle : undefined,
    displayName: publicText(data.displayName),
    avatar: safeAvatarUrl(data.avatarUrl),
    banner: safeAvatarUrl(data.banner?.artworkUrl),
    rank: data.ranked === true ? count(data.rank) : undefined,
    tier: data.community === true ? undefined : publicText(data.tier),
    level: count(data.level),
    badgeCount: count(data.badgeCount),
    songs: count(data.submissionCount),
    upvotes: count(data.totalUpvotes),
    badges,
    nextLevel: data.community === true ? undefined : nextLevel,
  };
}

export type UnisonSubmission = {
  id: number;
  title: string;
  videoId: string;
  artist?: string;
  album?: string;
  duration?: number;
  artwork: string;
  syncType?: string;
};

export async function readUnisonSubmissions(keyId: string, signal: AbortSignal): Promise<UnisonSubmission[] | undefined> {
  if (!keyIdPattern.test(keyId)) return;
  const limit = 4;
  const data = await readPublicData<{ submissions?: {
    id?: unknown; videoId?: unknown; song?: unknown; artist?: unknown; album?: unknown; duration?: unknown;
    hidden?: unknown; syncType?: unknown;
  }[] }>(`/users/${keyId}/submissions?limit=${limit}`, signal);
  if (!Array.isArray(data?.submissions)) return;
  return data.submissions.slice(0, limit).flatMap(row => {
    const id = count(row?.id);
    const title = publicText(row?.song);
    const videoId = row?.videoId;
    if (id === undefined || !title || !isString(videoId) || !videoIdPattern.test(videoId) || row.hidden === true) return [];
    return [{
      id, title, videoId, artist: publicText(row.artist), album: publicText(row.album), duration: count(row.duration),
      artwork: `${site}/artwork/image?v=${videoId}`,
      syncType: row.syncType === "richsync" ? "Word synced" : row.syncType === "linesync" ? "Line synced"
        : row.syncType === "plain" ? "Plain lyrics" : undefined,
    }];
  });
}

function normalizeTrackName(name: string) {
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}

export async function findUnisonSpotifyTrack(song: UnisonSubmission, host: Host, signal: AbortSignal) {
  const details = await readPublicData<{ videoId?: unknown; isrc?: unknown }>(`/lyrics/${song.id}`,
    AbortSignal.any([signal, AbortSignal.timeout(3_000)])).catch(ignoreFailure);
  if (signal.aborted) return;
  const isrc = details?.videoId === song.videoId ? normalizeIsrc(publicText(details.isrc)) : undefined;
  if (isrc) {
    const tracks = await within(host.searchTracks(`isrc:${isrc}`), 3_500);
    if (signal.aborted) return;
    const exact = tracks?.find(track => normalizeIsrc(track.external_ids?.isrc) === isrc);
    if (exact) return exact.uri;
  }

  if (!song.artist) return;
  const creditedArtists = song.artist.split(/[,、]/).map(name => name.trim()).filter(Boolean);
  const artistNames = new Set([song.artist, ...creditedArtists].map(normalizeTrackName));
  const title = normalizeTrackName(song.title);
  const query = `${song.title} ${creditedArtists[0] ?? song.artist}`;
  const results = await within(host.searchTracks(query, 8), 3_500);
  if (signal.aborted) return;
  const tracks = results ?? await within(host.searchTrackSuggestions(query), 3_500);
  const matches = tracks?.filter(track => normalizeTrackName(track.name) === title &&
    track.artists.some(artist => artistNames.has(normalizeTrackName(artist.name))) &&
    (!song.duration || !track.duration_ms || Math.abs(track.duration_ms - song.duration * 1000) <= 8000));
  const album = song.album && normalizeTrackName(song.album);
  return (matches?.find(track => album && track.album?.name && normalizeTrackName(track.album.name) === album)
    ?? matches?.[0])?.uri;
}
