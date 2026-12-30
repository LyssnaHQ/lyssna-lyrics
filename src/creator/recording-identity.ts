import { within } from "../request-timeout";
import { catalogueTrack } from "../spotify-song";
import { upperBound } from "../timeline";
import type { Host } from "../host";
import type { RecordingCode } from "./recording-store";
import { normalizeIsrc } from "../spotify-track-metadata";
import {
  deferRecordingCodes, hasRecordingCode, indexSongCodes, lookupBatchSize, missingRecordingCodes as unindexed,
  needsRecordingCode, recordingKey, remember, restoreRecordings, saveCodes, setRecordingWriter,
  storedRecordings as stored, type Stored,
} from "./recording-index";

export {
  forgetRecording, indexRecording, recordingAliases, recordingCode, recordingKey, watchRecordingMatches,
} from "./recording-index";

type Song = { uri: string; duration?: number; isrc?: string; title?: string };
const pending = new Map<string, Promise<void>>();
let backfill: Promise<void> | undefined;
let host: Host | undefined;
let load: (() => Promise<Stored[]>) | undefined;
let loaded: Promise<void> | undefined;
let singlesUntil = 0;

// Keep the original storage URI. Workers get that URI from the main window,
// so existing recordings need neither a tile migration nor a second copy.
export function configureRecordingMatches(
  source: Host, list: () => Promise<Stored[]>, save: ((changes: RecordingCode[]) => Promise<void>) | undefined,
) {
  host = source;
  load = list;
  setRecordingWriter(save);
}

async function ready() {
  if (load) await (loaded ??= restoreRecordings(load).catch(() => { loaded = undefined; }));
}

// Only the primary recording code counts. Alternate IDs on a Spotify track
// can point at different audio, including clean and explicit versions.
async function lookupBatch(source: Host, ids: string[], uris: string[]) {
  const tracks = await source.lookupTracks(ids);
  if (!tracks) return false;
  const changes: RecordingCode[] = [];
  tracks.forEach((track, i) => {
    const code = normalizeIsrc(track?.external_ids?.isrc);
    if (code && track?.uri === uris[i] && !hasRecordingCode(uris[i])) remember(uris[i], code, changes);
  });
  saveCodes(changes);
  return true;
}

async function lookupSingle(source: Host, id: string, uri: string) {
  const code = normalizeIsrc(await source.lookupIsrc(id));
  if (code && !hasRecordingCode(uri)) remember(uri, code);
}

// Late answers can fill in missing codes, but never supersede new ones
// supplied by playback or a playlist while the lookup was pending.
async function lookup(source: Host, uris: string[]) {
  const ids = uris.map(uri => uri.slice("spotify:track:".length));
  if (uris.length > 1 && Date.now() >= singlesUntil) {
    if (!await within(lookupBatch(source, ids, uris), 4_000)) singlesUntil = Date.now() + 60_000;
    if (uris.every(hasRecordingCode)) return;
  }
  for (let i = 0; i < uris.length; i += 4) {
    await Promise.all(uris.slice(i, i + 4).map((uri, j) => {
      if (!hasRecordingCode(uri)) return within(lookupSingle(source, ids[i + j], uri), 8_000);
    }));
  }
}

async function identify(keys: string[], signal?: AbortSignal) {
  if (!host) return;
  const missing = [...new Set(keys)].filter(uri => catalogueTrack.test(uri) && needsRecordingCode(uri));
  for (let start = 0; start < missing.length && !signal?.aborted;) {
    const batch = missing.slice(start, start + (Date.now() < singlesUntil ? 4 : lookupBatchSize));
    start += batch.length;
    const fresh: string[] = [];
    // Many tracks can share one pending request. Keep already resolved
    // entries in the batch barrier so other callers can finish registering.
    const tasks = new Set<Promise<void> | undefined>();
    for (const uri of batch) {
      const active = pending.get(uri);
      if (!active && needsRecordingCode(uri)) fresh.push(uri);
      else tasks.add(active);
    }
    if (fresh.length) {
      // A new view can join this batch before the previous one closes.
      const task = lookup(host, fresh).finally(() => {
        const missed: string[] = [];
        for (const uri of fresh) {
          pending.delete(uri);
          if (!hasRecordingCode(uri)) missed.push(uri);
        }
        deferRecordingCodes(missed);
      });
      for (const uri of fresh) pending.set(uri, task);
      tasks.add(task);
    }
    await Promise.all(tasks);
  }
}

// Duration and title prioritize metadata requests for unindexed releases.
// They never establish a match.
const durationToleranceMs = 2_000;
function candidate(song: Song, item: Stored) {
  return !song.duration || !item.duration || Math.abs(song.duration - item.duration) <= durationToleranceMs ||
    (!!song.title && song.title === item.track?.title);
}

// Build each index only when the opposite list has an unindexed entry.
// Missing durations remain candidates. For a known duration, only the
// nearest length on either side can affect priority.
function lookupPriority<T extends { duration?: number }>(items: T[], titleOf: (item: T) => string | undefined) {
  const titles = new Set<string>();
  for (const item of items) {
    const title = titleOf(item);
    if (title) titles.add(title);
  }
  let lengths: Float64Array | undefined;
  return (title?: string, duration?: number) => {
    if (title && titles.has(title)) return 0;
    if (!duration) return 1;
    lengths ??= sortedDurations(items);
    if (!lengths.length) return 1;
    const next = upperBound(lengths, duration);
    return (next > 0 && duration - lengths[next - 1] <= durationToleranceMs) ||
      (next < lengths.length && lengths[next] - duration <= durationToleranceMs) ? 1 : 2;
  };
}

// A single unknown length makes every duration eligible.
function sortedDurations(items: { duration?: number }[]) {
  const lengths = new Float64Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const duration = items[i].duration;
    if (!duration) return lengths.subarray(0, 0);
    lengths[i] = duration;
  }
  return lengths.sort();
}

export async function matchRecordingRows(songs: Song[], signal?: AbortSignal) {
  await ready();
  if (signal?.aborted) return;
  const missing = indexSongCodes(songs);
  if (!stored.size || (!missing && !unindexed.size)) return;
  const rows = songs.filter(song => (unindexed.size > 0 || !hasRecordingCode(song.uri)) &&
    catalogueTrack.test(song.uri) && !stored.get(recordingKey(song.uri))?.coverage.sealed);
  if (!rows.length) return;
  const records = [...stored.values()].filter(item => catalogueTrack.test(item.key));
  if (!records.length) return;

  const titles: string[] = [], first: string[] = [], rest: string[] = [];
  const groups = [titles, first, rest];
  let rowPriority, recordingPriority;
  for (const item of records) {
    if (hasRecordingCode(item.key)) continue;
    rowPriority ??= lookupPriority(rows, song => song.title);
    groups[rowPriority(item.track?.title, item.duration)].push(item.key);
  }
  for (const song of rows) {
    if (hasRecordingCode(song.uri)) continue;
    recordingPriority ??= lookupPriority(records, item => item.track?.title);
    groups[recordingPriority(song.title, song.duration)].push(song.uri);
  }
  await identify([...titles, ...first, ...rest], signal);
}

async function matchRecording(song: Song) {
  const { uri } = song;
  if (!hasRecordingCode(uri)) await identify([uri]);
  if (unindexed.size && hasRecordingCode(uri) && !stored.get(recordingKey(uri))?.coverage.sealed) {
    // Join pending lookups for likely matches before starting a second copy.
    await identify([...unindexed].filter(key => candidate(song, stored.get(key)!)));
    if (!backfill && unindexed.size) {
      const remaining = [...unindexed].filter(key => !pending.has(key));
      if (remaining.length) backfill = identify(remaining).finally(() => { backfill = undefined; });
    }
  }
}

// Check coverage promptly so the volume lock can start capturing. Give a
// first write more time to find a sibling before committing a second copy.
// All batches share the same wait, even if a playlist lookup is still busy.
type Match = { request: Promise<void>; started: number; live?: Promise<void>; save?: Promise<void> };
const matching = new Map<string, Match>();

export async function resolveRecording(uri: string, duration?: number, wait?: "live" | "save" | "background") {
  if (!host || !catalogueTrack.test(uri)) return uri;
  await ready();
  if (stored.get(uri)?.coverage.sealed && hasRecordingCode(uri)) return uri;
  const playing = host.track();
  const current = playing && uri === "spotify:track:" + playing.id;
  const known = current && normalizeIsrc(playing.isrc);
  if (known) remember(uri, known);
  // Verify a cached alias against the current track before skipping it.
  const key = recordingKey(uri);
  if (stored.get(key)?.coverage.sealed || !stored.size || (stored.size === 1 && stored.has(uri))) {
    if (needsRecordingCode(uri) && !pending.has(uri)) void identify([uri]);
    return key;
  }
  if (hasRecordingCode(uri)) {
    if (!unindexed.size) return key;
  } else if (!needsRecordingCode(uri)) return key;
  let match = matching.get(uri);
  if (!match) {
    const song = { uri, duration: duration || (current ? host.duration() : undefined), title: current ? playing.title : undefined };
    const done = () => { matching.delete(uri); };
    const request = matchRecording(song).then(done, done);
    match = { request, started: performance.now() };
    matching.set(uri, match);
  }
  if (wait === "background") return key;
  if (!wait) await match.request;
  else {
    // Time in the share picker and behind earlier packets counts too.
    const left = match.started + (wait === "live" ? 1_000 : 5_000) - performance.now();
    if (left > 0) await (match[wait] ??= within(match.request, left));
  }
  return recordingKey(uri);
}
