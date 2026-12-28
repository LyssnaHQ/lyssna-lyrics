import { setBounded } from "../../bounded-cache";
import { recordingPercent, type RecordingCoverage } from "../../creator/captured-replay";
import { matchRecordingRows, recordingKey } from "../../creator/recording-identity";
import { rankedOrder } from "../../ranked-order";
import { isNumber } from "../../value-types";
import { orderKey } from "./playlist-order";
import type { PlaylistTrack } from "./playlist-queue";

export type Sort = {
  field: string;
  order: string;
  lyssnaRandomSeed?: number;
  lyssnaRecorded?: "asc" | "desc";
  lyssnaRecordingRevision?: number;
};
export type Query = { sort?: Sort; offset?: number; limit?: number; [key: string]: unknown };
export type SortedQuery = Query & { sort: Sort };
type Track = PlaylistTrack & { duration?: number | { milliseconds?: number }; duration_ms?: number };
export type Rows = Record<string, unknown> & { totalLength: number };
export type PlaylistEntry = Track | null | undefined;

type Snapshot = {
  uri: string;
  expires: number;
  pending?: Promise<Rows>;
  moved?: () => boolean;
  progress?: { rows: PlaylistEntry[]; published: Set<Track> };
};

export type RecordingScores = Map<string, { coverage: RecordingCoverage; duration?: number }>;

function trackDuration(track: Track) {
  return isNumber(track.duration) ? track.duration : track.duration?.milliseconds ?? track.duration_ms;
}

export function recordingOrder(records: RecordingScores, track: PlaylistEntry) {
  if (!track?.uri) return 0;
  const item = records.get(recordingKey(track.uri));
  if (!item) return 0;
  const duration = trackDuration(track);
  const percent = item.coverage.sealed ? 100 : recordingPercent(item.coverage, duration || item.duration || 0, false) ?? 0;
  // Reserve zero for unrecorded tracks. Each version has its own 0-100 range.
  return (item.coverage.version ?? 1) * 101 + percent;
}

function playlistOrder(items: PlaylistEntry[], seed: number, sign: number, progress?: RecordingScores) {
  return rankedOrder(items, progress
    ? item => sign * recordingOrder(progress, item)
    : (item, index) => orderKey(seed, item, index), !!progress);
}

// No page returned to Spotify ever owns this array. Keep the actual
// objects Spotify has seen, including duplicate positions for the same
// object. The Progress watcher only needs URI and duration for the rest.
function releasePage(page: Snapshot) {
  page.pending = undefined;
  if (!page.progress) return;
  const { rows, published } = page.progress;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row && !published.has(row)) rows[i] = { uri: row.uri, duration: trackDuration(row) };
  }
  page.progress = undefined;
}

function matchTracks(items: PlaylistEntry[]) {
  const songs = new Array<{ uri: string; isrc?: string; duration?: number }>(items.length);
  let count = 0;
  for (const item of items) {
    if (item?.uri) songs[count++] = { uri: item.uri, isrc: item.metadata?.isrc, duration: trackDuration(item) };
  }
  songs.length = count;
  return matchRecordingRows(songs);
}

const pageLifetime = 5000;
const nativeQuery = (query: Query, limit: number) => ({ ...query, sort: undefined, offset: 0, limit });

export function createPlaylistPages(
  launchSeed: number,
  custom: (uri: string, query?: Query) => query is SortedQuery,
  recordingScores: () => Promise<RecordingScores>,
) {
  const snapshots = new Map<string, Snapshot>();
  let expiryTimer: number | undefined;

  // Keep the sort watcher after Spotify stops paging through a playlist.
  // A single timer scans at most six entries and never holds evicted rows.
  function expirePages() {
    const now = Date.now();
    let next = Infinity;
    for (const page of snapshots.values()) {
      if (!page.pending) continue;
      if (page.expires > now) next = Math.min(next, page.expires);
      else releasePage(page);
    }
    expiryTimer = next === Infinity ? undefined : window.setTimeout(expirePages, Math.min(pageLifetime, next - now));
  }

  async function sortedPage<K extends "items" | "data", P extends Rows & Record<K, PlaylistEntry[]>>(
    uri: string, query: Query | undefined, key: K, reader: (uri: string, query?: Query) => Promise<P>,
    playback = false,
  ): Promise<P> {
    if (!custom(uri, query)) return reader(uri, query);
    const direction = query.sort.lyssnaRecorded;
    const seed = launchSeed ^ (query.sort.lyssnaRandomSeed ?? 0);
    const options = nativeQuery(query, -1);
    const cacheKey = JSON.stringify([key, uri, direction, seed, options]);
    let entry = snapshots.get(cacheKey);
    if (!entry?.pending || entry.expires <= Date.now()) {
      const pending = Promise.all([reader(uri, options), direction ? recordingScores() : undefined]).then(async ([result, progress]) => {
        if (result[key].length !== result.totalLength) throw new Error("Spotify returned an incomplete playlist.");
        if (progress) {
          // Keep Spotify responsive while missing release codes arrive in batches.
          const matching = matchTracks(result[key]);
          await Promise.race([matching, new Promise<void>(done => window.setTimeout(done, 600))]);
        }
        const order = playlistOrder(result[key], seed, direction === "desc" ? -1 : 1, progress);
        const cached = snapshots.get(cacheKey);
        if (cached?.pending === pending) {
          cached.expires = Date.now() + pageLifetime;
          expiryTimer ??= window.setTimeout(expirePages, pageLifetime);
          if (progress) {
            cached.moved = order.moved;
            cached.progress = { rows: order.sorted, published: new Set() };
          }
        }
        return { ...result, [key]: order.sorted };
      }).catch(error => {
        if (snapshots.get(cacheKey)?.pending === pending) snapshots.delete(cacheKey);
        throw error;
      });
      entry = setBounded(snapshots, cacheKey, { uri, expires: Infinity, pending }, 6);
    }
    const result = await entry.pending as P;
    // Playback reads the full snapshot. Give Spotify its own page array.
    if (playback) return result;
    const offset = query.offset ?? 0;
    const limit = query.limit ?? result.totalLength;
    const end = limit < 0 ? result.totalLength : offset + limit;
    const rows = result[key].slice(offset, end);
    if (entry.progress) {
      if (rows.length === result.totalLength) entry.progress = undefined;
      else for (const row of rows) if (row) entry.progress.published.add(row);
    }
    return { ...result, [key]: rows, offset, limit,
      ...(Object.hasOwn(result, "mayHaveMore") && { mayHaveMore: end < result.totalLength }) };
  }

  // Both Spotify APIs request metadata and a page together. Keep their
  // different response fields and use the original methods for native sorts.
  function withSortedPage<T, K extends keyof T>(
    read: (uri: string, metadata?: unknown, query?: Query) => Promise<T>,
    page: (uri: string, query?: Query) => Promise<T[K]>, key: K,
  ) {
    return async (uri: string, metadata?: unknown, query?: Query) => {
      if (!custom(uri, query)) return read(uri, metadata, query);
      const [result, rows] = await Promise.all([read(uri, metadata, nativeQuery(query, 0)), page(uri, query)]);
      return { ...result, [key]: rows };
    };
  }

  return { snapshots, sortedPage, withSortedPage };
}
