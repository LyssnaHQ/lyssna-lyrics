import { isString } from "./value-types";

export const playlistContentsChanged = "lyssna-lyrics:playlist-contents-changed";

export function playlistId(input: string) {
  return /^(?:(?:https:\/\/open\.spotify\.com)?\/(?:intl-[^/]+\/)?playlist\/|spotify:playlist:)?([A-Za-z0-9]{22})(?:[/?#]|$)/.exec(input.trim())?.[1];
}

// Strict catalogue IDs and URIs. Parsing user links is intentionally more permissive.
export const catalogueId = /^[A-Za-z0-9]{22}$/;
export const catalogueAlbum = /^spotify:album:([A-Za-z0-9]{22})$/;
export const catalogueArtist = /^spotify:artist:([A-Za-z0-9]{22})$/;
export const cataloguePlaylist = /^spotify:playlist:([A-Za-z0-9]{22})$/;
export const playlistPath = /^\/playlist\/([A-Za-z0-9]{22})(?:[?#]|$)/;
export const catalogueTrack = /^spotify:track:([A-Za-z0-9]{22})$/;
export const localTrack = /^spotify:local:([^:]*):([^:]*):([^:]*):(\d+)$/;

export function isSongUri(uri: string | undefined) {
  return !!uri && (catalogueTrack.test(uri) || localTrack.test(uri));
}

export function spotifySongKey(uri: string | undefined) {
  return catalogueTrack.exec(uri ?? "")?.[1] ?? (uri && localTrack.test(uri) ? uri : undefined);
}

export function spotifySongUri(key: string) {
  return key.startsWith("spotify:local:") ? key : `spotify:track:${key}`;
}

// Imported credits preserve empty slots. Playback and recording tags omit them.
export function artistLabel(artists?: readonly { name?: string }[], skipEmpty = false) {
  if (!artists?.length) return "";
  const single = artists.length === 1 && artists[0]?.name;
  if (isString(single)) return single;
  const names = artists.map(artist => artist.name);
  return (skipEmpty ? names.filter(Boolean) : names).join(", ");
}

export function decodeLocalTag(part: string) {
  const spaced = part.includes("+") ? part.replaceAll("+", " ") : part;
  try { return spaced.includes("%") ? decodeURIComponent(spaced) : spaced; }
  catch { return part; }
}

export function localSongTags(
  uri: string,
  known?: { title?: string; artist?: string; album?: string },
  match = localTrack.exec(uri),
) {
  if (!match) return;
  return {
    artist: known?.artist || decodeLocalTag(match[1]),
    album: known?.album || decodeLocalTag(match[2]),
    title: known?.title || decodeLocalTag(match[3]),
    duration: Number(match[4]) * 1000,
  };
}
