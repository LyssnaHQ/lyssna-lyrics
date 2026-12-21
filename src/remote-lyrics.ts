import type { Track } from "./host";
import type { Line, Lyrics } from "./lyssna/types";
import { parseLocalTtml } from "./local-lyrics";
import { fromLrc } from "./lrc";
import { normalizeIsrc } from "./spotify-track-metadata";
import { safeAvatarUrl } from "./discord-lookup";

async function request(url: URL, signal: AbortSignal) {
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal });
  return response.ok ? response : undefined;
}

export async function readLrcRed(track: Track, _duration: number, signal: AbortSignal) {
  if (!track.isrc || !/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(track.isrc)) return;
  const response = await request(new URL(`https://lrc.red/s/${track.isrc}.ttml`), signal);
  if (!response) return;
  const lyrics = parseLocalTtml(await response.text());
  return { ...lyrics, source: "lrc.red" };
}

// Only a confirmed miss (null) warrants a broader lookup. Keep the original
// timeout and song length for parsing, even when dropping the query parameter.
async function matchDuration(url: URL, duration: number, signal: AbortSignal,
  read: (url: URL, duration: number, signal: AbortSignal) => Promise<Lyrics | null | undefined>) {
  const result = await read(url, duration, signal);
  if (result !== null || !url.searchParams.has("duration") || signal.aborted) return result;
  url.searchParams.delete("duration");
  return read(url, duration, signal);
}

export async function readLrcLib(track: Track, duration: number, signal: AbortSignal) {
  if (!track.title || !track.artist) return;
  const url = new URL("https://lrclib.net/api/get");
  url.searchParams.set("track_name", track.title);
  url.searchParams.set("artist_name", track.artist);
  if (track.album) url.searchParams.set("album_name", track.album);
  if (duration > 0) url.searchParams.set("duration", String(Math.floor(duration / 1000)));
  return (await matchDuration(url, duration, signal, fetchLrcLib)) ?? undefined;
}

async function fetchLrcLib(url: URL, duration: number, signal: AbortSignal): Promise<Lyrics | null | undefined> {
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal });
  if (response.status === 404) return null;
  if (!response.ok) return;
  const result = await response.json() as { instrumental?: boolean; syncedLyrics?: string; plainLyrics?: string };
  if (result.instrumental === true) return { source: "LRCLIB", lines: [], synced: false, instrumental: true };
  return fromLrc("LRCLIB", result.syncedLyrics ?? "", result.plainLyrics ?? "", duration);
}

const unisonCache = new Map<string, { etag: string; lyrics: WeakRef<Lyrics> }>();

export function clearUnisonCache() {
  unisonCache.clear();
}

export async function readUnison(track: Track, duration: number, signal: AbortSignal): Promise<Lyrics | null | undefined> {
  const url = new URL("https://unison.betterlyrics.org/lyrics");
  const isrc = normalizeIsrc(track.isrc);
  const spotifyId = !track.local && /^[a-z\d]{22}$/i.test(track.id) ? track.id : undefined;
  if (isrc) url.searchParams.set("isrc", isrc);
  if (spotifyId) url.searchParams.set("spotify", spotifyId);
  const artist = track.artist || track.artists;
  if (track.title && artist) {
    url.searchParams.set("song", track.title);
    url.searchParams.set("artist", artist);
    if (duration > 0) url.searchParams.set("duration", String(Math.round(duration / 1000)));
  } else if (!isrc && !spotifyId) return;
  return matchDuration(url, duration, signal, fetchUnison);
}

async function fetchUnison(url: URL, duration: number, signal: AbortSignal): Promise<Lyrics | null | undefined> {
  const key = url.href;
  const cached = unisonCache.get(key);
  // Hold the song through revalidation so a 304 always has a live body.
  const previous = cached?.lyrics.deref();
  const response = await fetch(url, {
    credentials: "omit", referrerPolicy: "no-referrer", signal,
    headers: cached && previous ? { "If-None-Match": cached.etag } : undefined,
  });
  if (response.status === 304) return previous;
  unisonCache.delete(key);
  if (response.status === 404) return null;
  if (!response.ok) return;
  const result = await response.json() as { success?: boolean; data?: {
    lyrics?: unknown; format?: unknown; videoId?: unknown;
    submitter?: { keyId?: unknown; displayName?: unknown; avatarUrl?: unknown; level?: unknown; badgeCount?: unknown };
  } } | null;
  if (result?.success !== true || !result.data) return;
  const { lyrics: text, format, videoId, submitter } = result.data;
  if (typeof text !== "string" || !text.trim() || typeof videoId !== "string" || !/^[\w-]{11}$/.test(videoId) ||
      typeof submitter?.keyId !== "string" || !/^[a-f\d]{64}$/i.test(submitter.keyId) ||
      typeof submitter.displayName !== "string" || !submitter.displayName.trim()) return;

  const source = "Unison";
  const parsed = format === "ttml" ? parseLocalTtml(text, duration)
    : format === "lrc" ? fromLrc(source, text, "", duration)
      : format === "plain" ? fromLrc(source, "", text, duration) : undefined;
  if (!parsed?.lines.length) return;
  const lyrics: Lyrics = { ...parsed, source, unison: { videoId, submitter: {
    keyId: submitter.keyId, displayName: submitter.displayName.trim(), avatar: safeAvatarUrl(submitter.avatarUrl),
    level: typeof submitter.level === "number" && Number.isSafeInteger(submitter.level) && submitter.level >= 0 ? submitter.level : undefined,
    badgeCount: typeof submitter.badgeCount === "number" && Number.isSafeInteger(submitter.badgeCount) && submitter.badgeCount >= 0 ? submitter.badgeCount : undefined,
  } } };
  const etag = response.headers.get("ETag");
  if (etag) {
    unisonCache.set(key, { etag, lyrics: new WeakRef(lyrics) });
    if (unisonCache.size > 100) unisonCache.delete(unisonCache.keys().next().value!);
  }
  return lyrics;
}

export async function within<T>(request: Promise<T> | undefined, ms: number): Promise<T | undefined> {
  if (!request) return;
  let timer = 0;
  try {
    return await Promise.race([request, new Promise<undefined>((resolve) => {
      timer = window.setTimeout(resolve, ms);
    })]);
  } catch {
    return undefined;
  } finally {
    window.clearTimeout(timer);
  }
}

export function parseSpotifyLyrics(response: unknown, duration: number): Lyrics | undefined {
  const lyrics = (response as { lyrics?: { syncType?: string; lines?: unknown[] } } | null)?.lyrics;
  if (!lyrics || !Array.isArray(lyrics.lines)) return;
  const synced = lyrics.syncType === "LINE_SYNCED";
  const lines: Line[] = [];
  for (const raw of lyrics.lines.slice(0, 2000)) {
    const row = raw as { words?: unknown; startTimeMs?: unknown } | null;
    const text = typeof row?.words === "string" ? row.words.trim() : "";
    if (!text || /^[\s♪♫♬]+$/u.test(text)) continue;
    const time = typeof row?.startTimeMs === "string" || typeof row?.startTimeMs === "number" ? Number(row.startTimeMs) : NaN;
    if (synced && (!Number.isFinite(time) || time < 0)) continue;
    lines.push({ text, start_ms: synced ? time : 0, end_ms: 0, words: [],
      translation: "", romanization: "", background: false, opposite: false });
  }
  if (!lines.length) return;
  if (synced) {
    lines.sort((a, b) => a.start_ms - b.start_ms);
    lines.forEach((line, index) => {
      line.end_ms = Math.max(line.start_ms, lines[index + 1]?.start_ms ?? (duration > line.start_ms ? duration : line.start_ms + 5000));
    });
  }
  return { source: "Spotify", synced, instrumental: false, lines };
}
