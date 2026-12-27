import { useMemo } from "react";
import type { MotionArtworkTrack } from "../motion-artwork-storage";
import { rankedOrder } from "../ranked-order";
import { localSongTags } from "../spotify-song";
import { recordingPercent, type RecordedSongInfo, type RecordingCoverage, type RecordingVersion } from "./captured-replay";
import { recordingKey } from "./recording-identity";
import type { RecordedPlaylist } from "./playlist-library";

export type Entry = { key: string; bytes?: number; version?: RecordingVersion; track?: MotionArtworkTrack;
  savedAt?: number; usedAt?: number; duration?: number; coverage?: RecordingCoverage };

type Songs = ReadonlyMap<string, RecordedSongInfo | undefined>;
type Tracks = Map<string, RecordedPlaylist["tracks"][number]>;
interface ListOptions {
  entries?: Entry[] | null;
  playlist?: RecordedPlaylist;
  songs: Songs;
  audio: boolean;
  sort: string;
  query: string;
  limit: number;
  checked: ReadonlySet<string>;
}

export const timestamp = (item: Entry) => item.savedAt ?? item.usedAt ?? 0;
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function playlistIndex(playlist?: RecordedPlaylist) {
  const positions = new Map<string, number>();
  const tracks: Tracks = new Map();
  for (const track of playlist?.tracks ?? []) {
    const key = recordingKey(track.uri);
    // Duplicates use the first position and last copy's metadata.
    if (!positions.has(key)) positions.set(key, track.position);
    tracks.set(key, track);
  }
  return { positions, tracks };
}

// Metadata arrives in batches. Keep unchanged rows and their searchable
// text while a new batch fills in other tracks.
function rowDetails(tracks: Tracks) {
  const resolved = new WeakMap<Entry, { song?: RecordedSongInfo; row: Entry }>();
  const labels = new WeakMap<Entry, string>();
  function resolve(item: Entry, songs: Songs) {
    // Only a playlist duration can override complete recording metadata.
    if (item.track && item.duration && !tracks.size) return item;
    const song = songs.get(item.key);
    const cached = resolved.get(item);
    if (cached && cached.song === song) return cached.row;
    const duration = tracks.get(item.key)?.duration || item.duration || song?.duration || localSongTags(item.key)?.duration;
    const track = item.track ?? song;
    const row = track === item.track && Object.is(duration, item.duration) ? item : { ...item, duration, track };
    resolved.set(item, { song, row });
    return row;
  }
  function label(item: Entry) {
    let text = labels.get(item);
    if (text === undefined) {
      const local = localSongTags(item.key);
      const song = item.track ?? tracks.get(item.key);
      text = fold([item.key, song?.title, song?.artists, song?.album, local?.title, local?.artist, local?.album].join(" "));
      labels.set(item, text);
    }
    return text;
  }
  return { resolve, label };
}

// The two stores already return newest first. Filtering and local deletion
// preserve that order. Missing dates have timestamp zero and belong last.
function newestFirst(rows: Entry[]) {
  let last = Infinity;
  for (const row of rows) {
    const time = timestamp(row);
    if (!Number.isFinite(time) || time < 0 || time > last) return false;
    last = time;
  }
  return true;
}

const sortsByProgress = (sort: string) => sort === "complete" || sort === "partial";

function sortRows(rows: Entry[], sort: string, positions: Map<string, number>) {
  if (sort === "recent" && newestFirst(rows)) return rows;
  const progress = sortsByProgress(sort);
  const sign = sort === "old" || sort === "small" || sort === "partial" ? 1 : -1;
  return rankedOrder(rows, row => {
    if (sort === "playlist") return positions.get(row.key);
    let value: number | undefined;
    if (progress) {
      value = row.coverage?.sealed ? 100 : recordingPercent(row.coverage, row.duration || 0, false);
    } else {
      value = sort === "size" || sort === "small" ? row.bytes : timestamp(row) || undefined;
    }
    return value === undefined ? undefined : sign * value;
  }, progress).sorted;
}

// Ordinary browsing only requests visible rows. Count every pending match
// for search progress, but keep only the next request's keys.
function pendingDetails(rows: Entry[], songs: Songs, tracks: Tracks, audio: boolean,
  searching: boolean, needsDuration: boolean, limit: number) {
  const keys: string[] = [];
  let pending = 0;
  let unavailable = false;
  for (let i = 0; i < rows.length; i++) {
    if (!searching && (!audio || (!needsDuration && i >= limit))) break;
    const row = rows[i];
    if (row.track) continue;
    if (songs.has(row.key)) {
      if (searching && !tracks.has(row.key) && !songs.get(row.key)) unavailable = true;
    } else if (audio && row.key.startsWith("spotify:track:") &&
      (i < limit || searching || (needsDuration && !row.coverage?.sealed && !row.duration))) {
      pending++;
      if (keys.length < 50) keys.push(row.key);
    }
  }
  return { pending, unavailable, batchKeys: keys.join(",") };
}

export function useStoredList({ entries, playlist, songs, audio, sort, query, limit, checked }: ListOptions) {
  const { positions, tracks } = useMemo(() => playlistIndex(playlist), [playlist]);
  const details = useMemo(() => rowDetails(tracks), [tracks]);
  const needsDuration = sortsByProgress(sort);
  const base = useMemo(() => {
    const rows = playlist && entries ? entries.filter(item => positions.has(item.key)) : entries ?? [];
    return needsDuration ? rows : sortRows(rows, sort, positions);
  }, [entries, playlist, positions, needsDuration, sort]);

  const ordered = useMemo(() => {
    const rows = audio ? base.map(item => details.resolve(item, songs)) : base;
    return needsDuration ? sortRows(rows, sort, positions) : rows;
  }, [base, audio, songs, details, needsDuration, sort, positions]);

  const searching = !!query.trim();
  const sorted = useMemo(() => {
    if (!searching) return ordered;
    const terms = fold(query.trim()).split(/\s+/);
    return ordered.filter(item => {
      const text = details.label(item);
      return terms.every(term => text.includes(term));
    });
  }, [query, searching, ordered, details]);
  const chosen = useMemo(() => checked.size ? sorted.filter(item => checked.has(item.key)) : [], [sorted, checked]);
  const pending = useMemo(() => pendingDetails(ordered, songs, tracks, audio, searching, needsDuration, limit),
    [ordered, songs, tracks, audio, searching, needsDuration, limit]);
  return { ordered, sorted, chosen, searching, ...pending };
}
