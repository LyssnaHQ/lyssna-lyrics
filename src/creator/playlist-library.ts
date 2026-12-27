import { isNumber, isString } from "../value-types";
import { ignoreFailure } from "../ignore-failure";
import { artistLabel } from "../spotify-song";
import { diagnosticLoggingEnabled, logDiagnostic } from "../diagnostics";
import { Spicetify } from "../enhancements/compat";
import { recordingCode, recordingKey } from "./recording-identity";

export type PlaylistSong = {
  uri: string; uid?: string; title: string; artists: string; album?: string; duration?: number; isrc?: string;
  addedAt: string | number | null; addedBy?: string; position: number;
};
export type RecordedPlaylist = { uri: string; name: string; tracks: PlaylistSong[] };

type Row = { uri?: string; uid?: string; name?: string; artists?: { name?: string }[]; album?: { name?: string };
  isrc?: string; metadata?: { isrc?: string }; external_ids?: { isrc?: string }; externalIds?: { isrc?: string };
  duration?: { milliseconds?: number } | number; duration_ms?: number; addedAt?: string | number; added_at?: string;
  addedBy?: { uri?: string } | string; dateAdded?: number | string };
export async function readRecordedPlaylist(id: string, signal: AbortSignal): Promise<RecordedPlaylist> {
  const api = Spicetify.Platform?.PlaylistAPI;
  if (!api?.getContents) throw new Error("Spotify playlists unavailable.");
  const uri = "spotify:playlist:" + id;
  const metadata = await api.getMetadata?.(uri).catch(ignoreFailure);
  const tracks: RecordedPlaylist["tracks"] = [];
  // Without a sort or filter Spotify returns the playlist owner's custom order.
  while (true) {
    signal.throwIfAborted();
    const page = await api.getContents(uri, { offset: tracks.length, limit: 200 });
    const items: Row[] = page.items ?? [];
    if (!items.length && tracks.length < (page.totalLength ?? 0)) throw new Error("Incomplete playlist.");
    for (const row of items) {
      tracks.push({ position: tracks.length + 1, uri: row?.uri ?? "", uid: row?.uid, title: row?.name ?? "",
        isrc: row?.metadata?.isrc ?? row?.external_ids?.isrc ?? row?.externalIds?.isrc ?? row?.isrc,
        artists: artistLabel(row?.artists, true), album: row?.album?.name,
        duration: isNumber(row?.duration) ? row.duration : row?.duration?.milliseconds ?? row?.duration_ms,
        addedAt: row?.addedAt ?? row?.added_at ?? row?.dateAdded ?? null,
        addedBy: isString(row?.addedBy) ? row.addedBy : row?.addedBy?.uri });
    }
    if (!items.length || tracks.length >= (page.totalLength ?? (items.length < 200 ? tracks.length : Infinity))) break;
  }
  signal.throwIfAborted();
  return { uri, name: metadata?.name || "Spotify playlist", tracks };
}

export function playlistFiles<T extends { key: string }>(playlist: RecordedPlaylist, saved: Map<string, T>) {
  const files: T[] = [];
  if (!saved.size) return files;
  const seen = new Set<string>();
  for (const { uri } of playlist.tracks) {
    if (seen.has(uri)) continue;
    seen.add(uri);
    const item = saved.get(recordingKey(uri));
    if (item) files.push({ ...item, key: uri });
  }
  return files;
}

// Only a first pass with missing identifiers can benefit from a delayed retry.
export function shouldRetryMatches(
  songs: PlaylistSong[], records: ReadonlyMap<string, { key: string; track?: { title?: string } }>,
  complete: Set<string>, attempt: number,
) {
  const logging = diagnosticLoggingEnabled();
  if (!logging && (attempt || !records.size)) return false;

  const titles = logging ? new Set<string>() : undefined;
  let unindexedRecordings = 0;
  for (const item of records.values()) {
    if (!recordingCode(item.key)) {
      if (item.key.startsWith("spotify:track:")) {
        unindexedRecordings++;
        if (!logging) break;
      }
    } else if (titles && item.track?.title && complete.has(item.key)) titles.add(item.track.title);
  }
  if (!logging) {
    return songs.some(song => song.uri.startsWith("spotify:track:") &&
      (unindexedRecordings || !recordingCode(song.uri)) && !complete.has(recordingKey(song.uri)));
  }

  let shared = 0, sharedComplete = 0, unmatched = 0, missingIsrc = 0, sameTitleDifferentCode = 0;
  for (const song of songs) {
    const key = recordingKey(song.uri);
    const recorded = complete.has(key);
    if (key !== song.uri) {
      shared++;
      if (recorded) sharedComplete++;
    }
    if (recorded || !song.uri.startsWith("spotify:track:")) continue;
    unmatched++;
    if (!recordingCode(song.uri)) missingIsrc++;
    else if (song.title && titles?.has(song.title)) sameTitleDifferentCode++;
  }
  logDiagnostic?.("creator", "playlist-recording-matches", { songs: songs.length, recordings: records.size,
    shared, sharedComplete, missingIsrc, unindexedRecordings, sameTitleDifferentCode });
  return !attempt && records.size > 0 && unmatched > 0 && (missingIsrc > 0 || unindexedRecordings > 0);
}
