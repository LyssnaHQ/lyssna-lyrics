import { ignoreFailure } from "../../ignore-failure";
import type { Host, Track } from "../../host";
import { confirmedLocalTrackIsrc, recordingName } from "../../local-track-isrc";
import { catalogueTrack, localSongTags } from "../../spotify-song";
import { normalizeIsrc } from "../../spotify-track-metadata";
import type { PlaylistTrack } from "./playlist-queue";

export type PlaylistItem = PlaylistTrack & {
  uri: string;
  name?: string;
  album?: { name?: string };
  artists?: { name: string }[];
  duration?: { milliseconds?: number };
};
export type PlaylistApi = {
  getContents(uri: string, query: Record<string, unknown>): Promise<{ items: PlaylistItem[]; totalLength: number }>;
};
type LocalFile = {
  uri: string;
  isrc: string;
  name: string;
  artist: string;
  duration: number;
  metadata: Record<string, string>;
};
export type Selection = { tracks: PlaylistItem[]; replacements: Map<PlaylistItem, LocalFile> };

function localFiles(tracks: PlaylistItem[]): LocalFile[] {
  const files: LocalFile[] = [];
  for (const item of tracks) {
    if (item.isPlayable === false || item.isBanned || item.is19PlusOnly) continue;
    const tags = localSongTags(item.uri);
    if (!tags) continue;
    const name = item.name || tags.title;
    const artist = item.artists?.[0]?.name || tags.artist;
    const duration = item.duration?.milliseconds || tags.duration;
    const song: Track = { id: item.uri, local: true, title: name, artist, artists: artist,
      album: item.album?.name || tags.album, cover: "", isrc: item.metadata?.isrc };
    const isrc = confirmedLocalTrackIsrc(song, duration, tags);
    if (!isrc) continue;
    files.push({ uri: item.uri, name, artist, duration, isrc,
      metadata: { ...item.metadata, is_local: "true", title: name, artist_name: artist, album_title: tags.album, duration: String(duration) } });
  }
  return files;
}

function indexLibrary(library: LocalFile[]) {
  const byName = new Map<string, LocalFile[]>();
  for (const file of library) {
    const name = recordingName(file.name);
    const sameName = byName.get(name);
    if (sameName) sameName.push(file);
    else byName.set(name, [file]);
  }
  return byName;
}

function localCandidates(tracks: PlaylistItem[], library: LocalFile[]) {
  const result: { item: PlaylistItem; id: string; files: LocalFile[] }[] = [];
  let byName: ReturnType<typeof indexLibrary> | undefined;
  for (const item of tracks) {
    if (item.isPlayable !== false || item.isBanned || item.is19PlusOnly) continue;
    const id = catalogueTrack.exec(item.uri)?.[1];
    if (!id) continue;
    // A fully playable playlist never needs the local title index.
    byName ??= indexLibrary(library);
    const files = byName.get(recordingName(item.name));
    if (files) result.push({ item, id, files });
  }
  return result;
}

function matchingFiles(item: PlaylistItem, files: LocalFile[], artistKeys: Map<LocalFile, string>) {
  const duration = item.duration?.milliseconds;
  const names = item.artists;
  if (!duration || !names?.length) return [];
  let artists: string[] | undefined;
  return files.filter(file => {
    if (!(file.duration > 0 && Math.abs(duration - file.duration) <= 2_000)) return false;
    if (files.length === 1) {
      const key = recordingName(file.artist);
      return names.some(artist => recordingName(artist.name) === key);
    }
    artists ??= names.map(artist => recordingName(artist.name));
    let artist = artistKeys.get(file);
    if (artist === undefined) {
      artist = recordingName(file.artist);
      artistKeys.set(file, artist);
    }
    return artists.includes(artist);
  });
}

export async function loadPlaylistMatches(
  host: Pick<Host, "lookupIsrc">,
  files: { getTracks(): Promise<PlaylistItem[]> },
  playlists: PlaylistApi,
  signal: AbortSignal,
  uri: string,
  query: Record<string, unknown>,
): Promise<Selection> {
  const library = localFiles(await files.getTracks());
  const tracks: PlaylistItem[] = [];
  const replacements = new Map<PlaylistItem, LocalFile>();
  if (!library.length) return { tracks, replacements };
  while (!signal.aborted) {
    const page = await playlists.getContents(uri, { ...query, offset: tracks.length, limit: 150 });
    tracks.push(...page.items);
    if (!page.items.length || tracks.length >= page.totalLength) break;
  }

  const pending = localCandidates(tracks, library);
  const artistKeys = new Map<LocalFile, string>();
  const codes = new Map<string, Promise<string | undefined>>();
  // Keep title matches in playlist order, even when artists or durations
  // later disagree. This preserves the lookup batches and abort points.
  for (let index = 0; index < pending.length && !signal.aborted; index += 4) {
    await Promise.all(pending.slice(index, index + 4).map(async ({ item, id, files }) => {
      const matches = matchingFiles(item, files, artistKeys);
      if (!matches.length) return;
      let lookup = codes.get(id);
      if (!lookup) {
        lookup = host.lookupIsrc(id, item.metadata?.isrc).catch(ignoreFailure);
        codes.set(id, lookup);
      }
      const isrc = normalizeIsrc(await lookup);
      let exact: LocalFile | undefined;
      for (const file of matches) {
        if (file.isrc !== isrc) continue;
        if (exact) return;
        exact = file;
      }
      if (exact) replacements.set(item, exact);
    }));
  }
  return { tracks, replacements };
}
