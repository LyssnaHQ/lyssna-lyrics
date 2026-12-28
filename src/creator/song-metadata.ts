import { catalogueId } from "../spotify-song";
import type { Track } from "./types";

export interface SongMeta {
  name: string;
  artists: string[];
  album?: string;
  spotifyId?: string;
  durationMs?: number;
  songwriters?: string[];
  spotifyFields?: MetaEntry[];
}
export interface MetaEntry {
  key: string;
  values: string[];
  cleared?: boolean;
}

export function creatorTrackMeta(track: Track): SongMeta {
  return {
    name: track.name,
    artists: track.artists.map(artist => artist.name),
    album: track.album?.name,
    spotifyId: track.is_local ? undefined : track.id,
    durationMs: track.duration_ms,
    songwriters: track.songwriters,
    spotifyFields: track.spotify?.isrc ? [{ key: "isrc", values: [track.spotify.isrc] }] : undefined,
  };
}

// Key names as the AMLL TTML DB stores them. Songwriters go to
// iTunesMetadata instead of an amll:meta tag.
export const META_KEYS = [
  "musicName",
  "artists",
  "isrc",
  "appleMusicId",
  "ncmMusicId",
  "qqMusicId",
  "ttmlAuthorGithub",
  "ttmlAuthorGithubLogin",
] as const;
export const AUTHOR_KEYS = ["ttmlAuthorGithub", "ttmlAuthorGithubLogin"];
/** Album and track ID are written separately. Artwork uses the catalogue. */
export const RESERVED_META_KEYS = ["album", "spotifyId", "coverUrl"];

export function defaultMetadata(
  meta: SongMeta,
  author: MetaEntry[] = [],
): MetaEntry[] {
  const known: Record<string, string[]> = {
    musicName: meta.name ? [meta.name] : [],
    artists: meta.artists,
  };
  for (const entry of author)
    if (AUTHOR_KEYS.includes(entry.key)) known[entry.key] = entry.values;
  return withTrackMetadata(
    META_KEYS.map((key) => ({ key, values: [...(known[key] ?? [])] })),
    meta,
  );
}

export function withTrackMetadata(entries: MetaEntry[], meta: SongMeta): MetaEntry[] {
  const defaults = new Map<string, MetaEntry>();
  if (meta.spotifyFields) {
    for (const entry of meta.spotifyFields) defaults.set(entry.key, entry);
  }
  if (meta.name) defaults.set("musicName", { key: "musicName", values: [meta.name] });
  if (meta.artists.length) defaults.set("artists", { key: "artists", values: meta.artists });
  const populated = entries.map((entry) => {
    const fallback = defaults.get(entry.key);
    if (!fallback) return entry;
    defaults.delete(entry.key);
    return !entry.values.length && !entry.cleared ? fallback : entry;
  });
  for (const entry of defaults.values()) populated.push(entry);
  return withSongwriters(populated, meta);
}

/** Fills Songwriter from the song's credits unless the entries already
 *  have one, even an emptied one the person cleared on purpose. */
export function withSongwriters(
  entries: MetaEntry[],
  meta: SongMeta,
): MetaEntry[] {
  if (!meta.songwriters?.length || entries.some(entry => entry.key === "songwriters")) return entries;
  const names = filled(meta.songwriters);
  if (!names.length) return entries;
  const after = entries.findIndex(entry => entry.key === "artists") + 1;
  return entries.toSpliced(after || entries.length, 0, { key: "songwriters", values: names });
}

export function metaProblem(key: string, value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  if (key === "isrc" && !/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(text))
    return "An ISRC is 12 characters, like USUM71703861.";
  if (
    (key === "appleMusicId" ||
      key === "ncmMusicId" ||
      key === "ttmlAuthorGithub") &&
    !/^\d+$/.test(text)
  )
    return "Use digits only.";
  if (key === "spotifyId" && !catalogueId.test(text))
    return "A Spotify ID is 22 letters and digits.";
  if (key === "qqMusicId" && !/^[A-Za-z0-9]+$/.test(text))
    return "Use letters and digits only.";
  if (key === "ttmlAuthorGithubLogin" && !/^[A-Za-z0-9-]{1,39}$/.test(text))
    return "That isn't a GitHub username.";
  return null;
}

export function songwriterNames(entries: MetaEntry[]) {
  // An explicitly cleared field must not pick up provider credits again.
  let writers: string[] | undefined;
  for (const entry of entries) {
    if (entry.key.trim() !== "songwriters") continue;
    writers ??= [];
    for (const name of entry.values) writers.push(name);
  }
  return writers && filled(writers);
}

export function filled(values: readonly (string | undefined)[]) {
  if (values.length < 2) {
    const text = values[0]?.toString().trim();
    return text ? [text] : [];
  }
  const unique = new Set<string>();
  for (const value of values) {
    const text = value?.toString().trim();
    if (text) unique.add(text);
  }
  return [...unique];
}
