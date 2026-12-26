import { artistLabel, catalogueAlbum, catalogueArtist } from "../spotify-song";
import type { Host, Track as SpotifyTrack } from "../host";
import { within } from "../remote-lyrics";
import { copyrightTexts } from "../spotify-album";
import { normalizeIsrc } from "../spotify-track-metadata";
import { filled, type MetaEntry, type SongMeta } from "./song-metadata";
import type { Track } from "./types";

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

export function creatorSpotifyTrack(track: Track): SpotifyTrack {
  return track.spotify ?? {
    id: track.id, title: track.name, artists: artistLabel(track.artists),
    artistLinks: track.artists, album: track.album?.name, cover: track.album?.images[0]?.url ?? "",
    local: track.is_local ? true : undefined,
  };
}

export async function readCreatorTrackMetadata(host: Host, track: Track): Promise<Partial<SongMeta>> {
  if (track.is_local) return {};
  const spotify = creatorSpotifyTrack(track);
  const knownAlbum = spotify.albumUri ? within(host.lookupAlbum(spotify.albumUri), 4000) : undefined;
  const reply = await within(host.lookupTrack(track.id), 4000);
  const song = reply?.uri === track.uri ? reply : undefined;
  const albumUri = spotify.albumUri ?? song?.album?.uri;
  const [album, isrc] = await Promise.all([
    knownAlbum ?? (albumUri && /^spotify:album:/.test(albumUri) ? within(host.lookupAlbum(albumUri), 4000) : undefined),
    normalizeIsrc(spotify.isrc) ?? normalizeIsrc(song?.external_ids?.isrc) ?? within(host.lookupIsrc(track.id), 4500),
  ]);
  const release = { ...song?.album, ...album };
  const spotifyFields: MetaEntry[] = [];
  function add(key: string, value?: string | number | (string | undefined)[]) {
    if (Array.isArray(value)) {
      const values = filled(value);
      if (values.length) spotifyFields.push({ key, values });
    } else {
      const text = value?.toString().trim();
      if (text) spotifyFields.push({ key, values: [text] });
    }
  }
  add("isrc", isrc);
  add("spotifyAlbumId", catalogueAlbum.exec(albumUri ?? "")?.[1]);
  add("spotifyArtistId", (song?.artists ?? spotify.artistLinks)?.map(artist =>
    catalogueArtist.exec(artist.uri ?? "")?.[1]));
  add("albumArtists", release.artists?.map(({ name }) => name));
  add("releaseDate", release.release_date ?? spotify.year);
  add("trackNumber", song?.track_number || undefined);
  add("discNumber", song?.disc_number || undefined);
  add("trackTotal", release.total_tracks || undefined);
  add("albumType", release.album_type);
  add("genres", release.genres);
  add("label", release.label);
  add("upc", release.external_ids?.upc ?? spotify.albumUpc);
  add("ean", release.external_ids?.ean);
  add("copyright", copyrightTexts(release, "C"));
  add("phonographicCopyright", copyrightTexts(release, "P"));
  add("explicit", song?.explicit === undefined ? undefined : String(song.explicit));
  return {
    name: song?.name || track.name,
    artists: (song?.artists ?? track.artists).map(({ name }) => name).filter(Boolean),
    album: release.name || track.album?.name,
    durationMs: track.duration_ms || song?.duration_ms,
    spotifyFields,
  };
}
