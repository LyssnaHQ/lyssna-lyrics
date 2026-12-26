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
const localTrack = /^spotify:local:([^:]*):([^:]*):([^:]*):(\d+)$/;

export function isSongUri(uri: string | undefined) {
  return !!uri && (catalogueTrack.test(uri) || localTrack.test(uri));
}

export function spotifySongKey(uri: string | undefined) {
  return catalogueTrack.exec(uri ?? "")?.[1] ?? (uri && localTrack.test(uri) ? uri : undefined);
}

export function spotifySongUri(key: string) {
  return key.startsWith("spotify:local:") ? key : `spotify:track:${key}`;
}

export function localSongTags(uri: string) {
  const match = localTrack.exec(uri);
  if (!match) return;
  const plus = uri.includes("+");
  const decode = (part: string) => {
    const spaced = plus ? part.replaceAll("+", " ") : part;
    try { return spaced.includes("%") ? decodeURIComponent(spaced) : spaced; }
    catch { return part; }
  };
  return { artist: decode(match[1]), album: decode(match[2]), title: decode(match[3]), duration: Number(match[4]) * 1000 };
}
