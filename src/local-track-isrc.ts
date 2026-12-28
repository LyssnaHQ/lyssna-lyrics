import { isNumber } from "./value-types";
import { ignoreFailure } from "./ignore-failure";
import { collapseWhitespace } from "./whitespace";
import { setBounded } from "./bounded-cache";
import { readLocalJson, writeLocalJson } from "./local-storage";
import { useEffect, useState } from "react";
import type { LyricHost, Track } from "./host";
import { lyssnaRequest } from "./lyssna-api";
import { lyricsChanged } from "./local-lyrics";
import { catalogueAlbum, catalogueId, localSongTags, spotifySongKey } from "./spotify-song";
import { normalizeIsrc, spotifyTrackMetadata } from "./spotify-track-metadata";

const matches = new Map<string, { until: number; result: Promise<string | undefined> }>();
export function recordingName(name?: string) {
  if (!name) return "";
  // ASCII is already in NFKC. Normalize before trimming because some
  // compatibility characters decompose to whitespace.
  if (/[^\x00-\x7f]/.test(name)) name = name.normalize("NFKC");
  return collapseWhitespace(name).toLowerCase();
}
const albumName = (name?: string) => recordingName(name).replace(/\s+-\s+(single|ep)$/, "");
const matchStorageKey = (trackId: string) => `lyssna-lyrics.local-isrc:${trackId}`;

function metadata(track: Track, duration: number, fields?: RegExpExecArray) {
  const tags = localSongTags(track.id, track, fields);
  const title = track.title || tags?.title;
  const artist = track.artist || tags?.artist;
  const album = albumName(track.album || tags?.album);
  const length = Number.isFinite(duration) && duration > 0 ? duration : tags?.duration;
  if (!title || !artist || !length) return;
  const normalizedTitle = recordingName(title);
  const normalizedArtist = recordingName(artist);
  const key = JSON.stringify([track.id, normalizedTitle, normalizedArtist, album, tags?.duration ?? Math.round(length)]);
  const fits = (name?: string, artists?: (string | undefined)[], ms?: number) =>
    isNumber(ms) && ms > 0 && Math.abs(ms - length) <= 2000 &&
    recordingName(name) === normalizedTitle &&
    !!artists?.some(name => recordingName(name) === normalizedArtist);
  return { title, artist, album, key, length, fits };
}

type Details = NonNullable<ReturnType<typeof metadata>>;

type CatalogueTrack = {
  title?: string; artists?: string[]; album?: string; duration_ms?: number; isrcs?: string[];
};

// Prefer matches from the same album, but allow a different release when
// the recording is missing from that album in the catalogue.
function preferAlbum<T>(items: T[], album: string, matches: (item: T) => boolean) {
  if (!album) return items;
  const same = items.filter(matches);
  return same.length ? same : items;
}

function catalogueMatches(results: CatalogueTrack[], { fits, album }: Details) {
  const candidates = results.filter(item => fits(item.title, item.artists, item.duration_ms));
  return preferAlbum(candidates, album, item => albumName(item.album) === album);
}

function sharedCode(codes: (string | undefined)[]) {
  const first = normalizeIsrc(codes[0]);
  if (!first) return;
  for (let i = 1; i < codes.length; i++) if (normalizeIsrc(codes[i]) !== first) return;
  return first;
}

// Automatic matches require a code for every result, with no conflicting codes.
function sharedRecording(items: { isrcs?: string[] }[]) {
  let code: string | undefined;
  for (const item of items) {
    const current = item.isrcs && sharedCode(item.isrcs);
    if (!current || (code && code !== current)) return;
    code = current;
  }
  return code;
}

async function resolveCatalogue(query: string) {
  const response = await lyssnaRequest(`/v1/tracks/resolve?${new URLSearchParams({ q: query })}`, { waitForInstall: true });
  if (response?.status === 404) return [];
  if (!response?.ok) throw new Error("The Lyssna catalogue is unavailable. Try again in a moment.");
  const result = await response.json() as { tracks?: CatalogueTrack[] };
  return Array.isArray(result.tracks) ? result.tracks : [];
}

export type LocalTrackSuggestion = {
  title: string;
  artists: string[];
  album?: string;
  duration: number;
  isrc: string;
};

export async function suggestLocalTrack(track: Track, duration: number): Promise<LocalTrackSuggestion | undefined> {
  const details = metadata(track, duration);
  if (!details) return;
  const results = await resolveCatalogue(`${details.title} ${details.artist}`);
  const eligible = catalogueMatches(results, details);
  const isrc = sharedRecording(eligible);
  const first = eligible[0];
  if (isrc && first?.title && first.artists && first.duration_ms) {
    return { title: first.title, artists: first.artists, album: first.album, duration: first.duration_ms, isrc };
  }
}

function saveLocalTrackMatch(track: Track, key: string, isrc: string) {
  writeLocalJson(matchStorageKey(track.id), { key, isrc });
  window.dispatchEvent(new CustomEvent(lyricsChanged, { detail: [track.id] }));
}

export function confirmLocalTrackIsrc(track: Track, duration: number, code: string) {
  const details = metadata(track, duration);
  const isrc = normalizeIsrc(code);
  if (!track.local || !details || !isrc) throw new Error("Couldn’t save this recording match.");
  saveLocalTrackMatch(track, details.key, isrc);
}

export async function matchLocalTrackIsrc(track: Track, duration: number, value: string, host: LyricHost) {
  const details = metadata(track, duration);
  if (!track.local || !details) throw new Error("The local file needs a title, artist, and duration to verify a match.");
  const input = value.trim();
  const isrc = normalizeIsrc(input);
  const link = /^(?:spotify:|https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?)(track|album)[:/]([A-Za-z0-9]{22})(?:[?#].*)?$/i.exec(input);
  const trackId = catalogueId.test(input) ? input : link?.[1].toLowerCase() === "track" ? link[2] : undefined;
  const albumId = link?.[1].toLowerCase() === "album" ? link[2] : undefined;
  if (albumId) {
    const match = await albumTrackIsrc(`spotify:album:${albumId}`, details, host);
    if (!match) throw new Error("Couldn’t find a single matching recording on this album.");
    return saveLocalTrackMatch(track, details.key, match);
  }
  if (!isrc && !trackId) throw new Error("Enter an ISRC, Spotify track link, or Spotify album link.");
  const results = await resolveCatalogue(isrc ?? trackId!).catch(error => {
    if (trackId) return [];
    throw error;
  });
  // A manually supplied code can identify one of several eligible recordings.
  const codes = new Set<string>();
  for (const item of results) {
    if (!item.isrcs || !details.fits(item.title, item.artists, item.duration_ms)) continue;
    for (const value of item.isrcs) {
      const code = normalizeIsrc(value);
      if (code) codes.add(code);
    }
  }
  let match = isrc ? codes.has(isrc) && isrc : codes.size === 1 && codes.values().next().value;
  if (!match && trackId && !codes.size) {
    const original = await spotifyTrackMetadata(trackId);
    if (original && details.fits(original.name, original.artists?.map(({ name }) => name), original.duration_ms)) {
      match = normalizeIsrc(original.external_ids?.isrc);
    }
  }
  if (!match && isrc) return { unverifiedIsrc: isrc };
  if (!match) throw new Error("Couldn’t verify a single ISRC for this title, artist, and duration.");
  saveLocalTrackMatch(track, details.key, match);
}

async function albumTrackIsrc(uri: string, details: Details, host: LyricHost) {
  const albumTracks = await host.albumTracks(uri);
  const ids = [...new Set(albumTracks.filter(item =>
    details.fits(item.name, item.artists.map(({ name }) => name), item.duration_ms))
    .map(item => spotifySongKey(item.uri)))];
  if (!ids.length || ids.length > 5 || ids.some(id => !id)) return;
  const codes = await Promise.all(ids.map(id => host.lookupIsrc(id!).catch(ignoreFailure)));
  return sharedCode(codes);
}

export function confirmedLocalTrackIsrc(track: Track, duration: number, fields?: RegExpExecArray) {
  if (!track.local) return;
  const tagged = normalizeIsrc(track.isrc);
  if (tagged) return tagged;
  try {
    // Library scans encounter many untagged files without a saved match.
    // Only decode tags and normalize names when there is a key to compare.
    const saved = readLocalJson(matchStorageKey(track.id)) as { key?: string; isrc?: string } | null;
    if (saved?.key && saved.key === metadata(track, duration, fields)?.key) return normalizeIsrc(saved.isrc);
  } catch { /* Search when a saved match cannot be read. */ }
}

export function localTrackIsrc(track: Track, duration: number, host: LyricHost) {
  const confirmed = confirmedLocalTrackIsrc(track, duration);
  if (confirmed) return Promise.resolve(confirmed);
  const details = metadata(track, duration);
  if (!details) return Promise.resolve(undefined);
  const { title, artist, album, key, fits } = details;
  const cached = matches.get(key);
  if (cached && Date.now() < cached.until) return cached.result;

  async function find() {
    const query = `${title} ${artist}`;
    const tracks = await host.searchTracks(query, 10).catch(() => []);
    const candidates = tracks.filter(candidate => fits(candidate.name, candidate.artists.map(({ name }) => name), candidate.duration_ms));
    if (candidates.length) {
      const selected = preferAlbum(candidates, album, candidate => albumName(candidate.album?.name) === album);
      if (selected.length > 5) return;
      const codes = await Promise.all(selected.map(candidate =>
        host.lookupIsrc(spotifySongKey(candidate.uri)!, candidate.external_ids?.isrc).catch(ignoreFailure)));
      if (codes.some(Boolean)) return sharedCode(codes);
    }
    const catalogue = await resolveCatalogue(query).catch(() => []);
    const selected = catalogueMatches(catalogue, details!);
    if (selected.some(item => item.isrcs?.length)) return selected.length <= 5 ? sharedRecording(selected) : undefined;
    if (track.albumUri && catalogueAlbum.test(track.albumUri)) {
      const code = await albumTrackIsrc(track.albumUri, details!, host).catch(ignoreFailure);
      if (code) return code;
    }

    const escape = (value: string) => value.replace(/[\\"]/g, "\\$&");
    const params = new URLSearchParams({
      query: `recording:"${escape(title)}" AND artist:"${escape(artist)}" AND isrc:[* TO *]`,
      fmt: "json", limit: "15",
    });
    const response = await fetch(`https://musicbrainz.org/ws/2/recording?${params}`, {
      credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return;
    const data = await response.json() as {
      recordings?: {
        title?: string; length?: number; isrcs?: string[];
        "artist-credit"?: { name?: string; artist?: { name?: string } }[];
        releases?: { title?: string }[];
      }[];
    };
    const recordings = (data.recordings ?? []).filter(item => fits(item.title,
      item["artist-credit"]?.flatMap(credit => [credit.name, credit.artist?.name]), item.length));
    const releases = preferAlbum(recordings, album, item =>
      !!item.releases?.some(release => albumName(release.title) === album));
    if (releases.length <= 5) return sharedRecording(releases);
  }
  const entry = {
    until: Date.now() + 60_000,
    result: find().then(isrc => {
      if (isrc) entry.until = Date.now() + 30 * 60_000;
      return isrc;
    }).catch(ignoreFailure),
  };
  return setBounded(matches, key, entry, 96).result;
}

export function useLocalTrackIsrc(track: Track | null, duration: number, host: LyricHost, enabled: boolean) {
  const [result, setResult] = useState<{ track: Track; isrc: string }>();
  useEffect(() => {
    if (!enabled || !track?.local || normalizeIsrc(track.isrc)) return;
    let generation = 0;
    let retry = 0;
    function resolve(song: Track) {
      window.clearTimeout(retry);
      const request = ++generation;
      void localTrackIsrc(song, duration, host).then(isrc => {
        if (request !== generation) return;
        setResult(isrc ? { track: song, isrc } : undefined);
        if (!isrc) retry = window.setTimeout(() => resolve(song), 60_000);
      });
    }
    const onLyrics = (event: Event) => {
      const ids = (event as CustomEvent<string[] | undefined>).detail;
      if (Array.isArray(ids) && track && ids.includes(track.id)) resolve(track);
    };
    resolve(track);
    window.addEventListener(lyricsChanged, onLyrics);
    return () => {
      generation++;
      window.clearTimeout(retry);
      window.removeEventListener(lyricsChanged, onLyrics);
    };
  }, [track, duration, host, enabled]);
  return normalizeIsrc(track?.isrc) ?? (result?.track === track ? result?.isrc : undefined);
}
