import { largestCover, type SpotifyImage } from "./spotify-album";
import { catalogueArtist, localSongTags, spotifySongKey } from "./spotify-song";
import { normalizeIsrc } from "./spotify-track-metadata";

export type SpotifyTrack = {
  uri?: string;
  uid?: string;
  name?: string;
  provider?: string;
  type?: string;
  artists?: Array<{ name?: string; uri?: string; id?: string }>;
  images?: SpotifyImage[];
  album?: { uri?: string; name?: string; images?: SpotifyImage[]; release_date?: string; releaseDate?: string; upc?: string };
  metadata?: Record<string, string>;
};

export type Track = {
  id: string;
  title: string;
  artists: string;
  artist?: string;
  artistUri?: string;
  artistLinks?: { name: string; uri?: string }[];
  cover: string;
  album?: string;
  albumUri?: string;
  albumUpc?: string;
  year?: string;
  isrc?: string;
  local?: true;
  dj?: boolean;
};

export function artwork(url: string) {
  return url.startsWith("spotify:image:") ? "https://i.scdn.co/image/" + url.slice("spotify:image:".length) : url;
}

export function albumArtwork(track: SpotifyTrack) {
  const metadata = track.metadata;
  const sized = metadata?.image_xlarge_url || metadata?.image_large_url;
  if (sized) return artwork(sized);
  return artwork(largestCover(track.album?.images, track.images, true) || metadata?.image_url || "");
}

function primaryArtist(track: SpotifyTrack) {
  const first = track.artists?.[0];
  if (first?.uri && catalogueArtist.test(first.uri)) return first.uri;
  const fallback = track.metadata?.artist_uri;
  if (fallback && catalogueArtist.test(fallback)) return fallback;
  if (first?.id) {
    const uri = `spotify:artist:${first.id}`;
    if (catalogueArtist.test(uri)) return uri;
  }
}

export function playbackTrack(track?: SpotifyTrack | null): Track | null {
  const id = spotifySongKey(track?.uri);
  if (!id || !track) return null;
  const { metadata, album, artists } = track;
  const local = localSongTags(id);
  const artistUri = primaryArtist(track);
  let artistLinks: Track["artistLinks"];
  let names = "";
  if (artists) {
    artistLinks = [];
    for (let i = 0; i < artists.length; i++) {
      const artist = artists[i];
      if (!artist?.name) continue;
      if (names) names += ", ";
      names += artist.name;
      const uri = artist.uri || (artist.id ? `spotify:artist:${artist.id}` : i === 0 ? artistUri : undefined);
      artistLinks.push({ name: artist.name, uri });
    }
  }
  return {
    ...(local ? { id, local: true as const } : { id }),
    title: track.name || metadata?.title || local?.title || "",
    artists: names || metadata?.artist_name || local?.artist || "",
    artistUri,
    artistLinks,
    artist: artists?.[0]?.name || metadata?.artist_name || local?.artist,
    album: album?.name || metadata?.album_title || local?.album,
    albumUri: album?.uri || metadata?.album_uri,
    albumUpc: album?.upc ?? metadata?.album_upc,
    isrc: normalizeIsrc(metadata?.isrc),
    year: /^(\d{4})(?:-|$)/.exec(album?.release_date ?? album?.releaseDate ?? metadata?.album_release_date ?? "")?.[1],
    cover: albumArtwork(track),
  };
}
