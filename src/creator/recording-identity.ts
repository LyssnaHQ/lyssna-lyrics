import { isString } from "../value-types";
import { ignoreFailure } from "../ignore-failure";
import { removeLocal, readLocalJson, writeLocalJson } from "../local-storage";
import { catalogueTrack } from "../spotify-song";
import { listen } from "../listen";
import { upperBound } from "../timeline";
import type { Host } from "../host";
import type { RecordingCode } from "./recording-store";
import { normalizeIsrc } from "../spotify-track-metadata";

type Song = { uri: string; duration?: number; isrc?: string; title?: string };
type Stored = { key: string; duration?: number; isrc?: string; track?: { title: string }; coverage: { sealed?: boolean; frames: number } };
const stored = new Map<string, Stored>();
const unindexed = new Set<string>();
let backfill: Promise<void> | undefined;
const codes = new Map<string, string>();
const releases = new Map<string, Set<string>>();
// Playback often asks about the same release several times between writes.
let lastGroup: Set<string> | undefined;
let lastPreferred: Stored | undefined;
const pending = new Map<string, Promise<void>>();
const matches = new EventTarget();
const aliasCache = "lyssna:recording-releases";
let cacheTimer: ReturnType<typeof setTimeout> | undefined;
let host: Host | undefined;
let load: (() => Promise<Stored[]>) | undefined;
let loaded: Promise<void> | undefined;
const lookupBatchSize = 50;
let persist: ((changes: RecordingCode[]) => Promise<void>) | undefined;
let singlesUntil = 0;

// Keep the original storage URI. Workers get that URI from the main window,
// so existing recordings need neither a tile migration nor a second copy.
export function configureRecordingMatches(source: Host, list: () => Promise<Stored[]>, save: typeof persist) {
  host = source;
  load = list;
  persist = save;
}

export function watchRecordingMatches(refresh: () => void, signal?: AbortSignal) {
  return listen(matches, "change", refresh, { signal });
}

// Only retain verified siblings of saved recordings, never the whole playlist.
function cacheAliases() {
  if (cacheTimer !== undefined) return;
  cacheTimer = setTimeout(() => {
    cacheTimer = undefined;
    const visited = new Set<string>();
    const aliases: [string, string][] = [];
    for (const key of stored.keys()) {
      const code = codes.get(key);
      if (!code) continue;
      const group = releases.get(code);
      if (!group || group.size < 2) continue;
      // A pair with any aliases has just one stored key.
      if (group.size > 2) {
        if (visited.has(code)) continue;
        visited.add(code);
      }
      for (const uri of group) if (!stored.has(uri)) aliases.push([uri, code]);
    }
    try {
      if (aliases.length) writeLocalJson(aliasCache, aliases.slice(-512));
      else removeLocal(aliasCache);
    } catch { /* Storage may be full. */ }
  }, 500);
}

function hasRecording(group: Set<string>) {
  for (const key of group) if (stored.has(key)) return true;
  return false;
}

// Keep metadata transactions bounded, even for large playlists.
function saveCodes(changes: RecordingCode[]) {
  for (let i = 0; i < changes.length; i += lookupBatchSize) {
    const batch = changes.length <= lookupBatchSize ? changes : changes.slice(i, i + lookupBatchSize);
    void persist?.(batch).catch(ignoreFailure);
  }
}

function remember(uri: string, code: string, changes?: RecordingCode[]) {
  unindexed.delete(uri);
  const known = codes.get(uri);
  if (known === code) return;
  lastGroup = lastPreferred = undefined;
  const previous = releases.get(known ?? "");
  previous?.delete(uri);
  codes.set(uri, code);
  const group = releases.get(code) ?? new Set<string>();
  group.add(uri);
  releases.set(code, group);
  const record = stored.get(uri);
  if (record && !record.isrc) {
    record.isrc = code;
    const change = { uri, isrc: code };
    if (changes) changes.push(change);
    else saveCodes([change]);
  }
  if (previous || (group.size > 1 && (record || hasRecording(group)))) {
    cacheAliases();
    matches.dispatchEvent(new Event("change"));
  }
}

export function indexRecording(item: Stored) {
  const { key, duration, isrc, coverage } = item;
  const previous = stored.get(key);
  const code = normalizeIsrc(isrc) ?? codes.get(key);
  stored.set(key, { key, duration: duration ?? previous?.duration, isrc: code,
    coverage: { frames: coverage.frames, sealed: coverage.sealed },
    track: item.track ? { title: item.track.title } : previous?.track });
  if (code) {
    if (codes.get(key) !== code) return remember(key, code);
    lastGroup = lastPreferred = undefined;
    if ((!previous || !!previous.coverage.sealed !== !!coverage.sealed) && (releases.get(code)?.size ?? 0) > 1) {
      cacheAliases();
      matches.dispatchEvent(new Event("change"));
    }
  } else if (catalogueTrack.test(key)) unindexed.add(key);
}

export function forgetRecording(uri?: string) {
  // A sibling with its own partial still has physical coverage after deletion.
  const cleared = uri ? [uri, ...recordingAliases(uri).filter(key => key !== uri && !stored.has(key))] : [];
  lastGroup = lastPreferred = undefined;
  if (uri) {
    stored.delete(uri);
    unindexed.delete(uri);
  } else {
    stored.clear();
    unindexed.clear();
  }
  matches.dispatchEvent(new Event("change"));
  cacheAliases();
  return cleared;
}

async function ready() {
  if (!load) return;
  await (loaded ??= load().then(items => {
    items.forEach(indexRecording);
    try {
      const aliases = readLocalJson(aliasCache, []);
      for (const [uri, code] of aliases) {
        if (catalogueTrack.test(uri) && isString(code) && normalizeIsrc(code) === code &&
            releases.has(code) && !codes.has(uri)) remember(uri, code);
      }
    } catch { /* Resolve missing codes through Spotify. */ }
  }).catch(() => { loaded = undefined; }));
}

// Only the primary recording code counts. Alternate IDs on a Spotify track
// can point at different audio, including clean and explicit versions.
async function lookup(source: Host, uris: string[]) {
  const ids = uris.map(uri => uri.slice("spotify:track:".length));
  if (uris.length > 1 && Date.now() >= singlesUntil) {
    const tracks = await source.lookupTracks(ids).catch(ignoreFailure);
    if (!tracks) singlesUntil = Date.now() + 60_000;
    const changes: RecordingCode[] = [];
    tracks?.forEach((track, i) => {
      const code = normalizeIsrc(track?.external_ids?.isrc);
      if (code && track?.uri === uris[i]) remember(uris[i], code, changes);
    });
    saveCodes(changes);
    if (tracks && uris.every(uri => codes.has(uri))) return;
  }
  for (let i = 0; i < uris.length; i += 4) {
    await Promise.all(uris.slice(i, i + 4).map(async (uri, j) => {
      if (codes.has(uri)) return;
      const code = normalizeIsrc(await source.lookupIsrc(ids[i + j]).catch(ignoreFailure));
      if (code) remember(uri, code);
    }));
  }
}

async function identify(keys: string[], signal?: AbortSignal) {
  if (!host) return;
  const missing = [...new Set(keys)].filter(uri => catalogueTrack.test(uri) && !codes.has(uri));
  for (let start = 0; start < missing.length && !signal?.aborted;) {
    const batch = missing.slice(start, start + (Date.now() < singlesUntil ? 4 : lookupBatchSize));
    start += batch.length;
    const fresh: string[] = [];
    // Many tracks can share one pending request. Keep already resolved
    // entries in the batch barrier so other callers can finish registering.
    const tasks = new Set<Promise<void> | undefined>();
    for (const uri of batch) {
      const active = pending.get(uri);
      if (!active && !codes.has(uri)) fresh.push(uri);
      else tasks.add(active);
    }
    if (fresh.length) {
      // A new view can join this batch before the previous one closes.
      const task = lookup(host, fresh).finally(() => {
        for (const uri of fresh) {
          if (codes.has(uri)) pending.delete(uri);
          else setTimeout(() => pending.delete(uri), 60_000);
        }
      });
      for (const uri of fresh) pending.set(uri, task);
      tasks.add(task);
    }
    await Promise.all(tasks);
  }
}

export const recordingCode = (uri: string) => codes.get(uri);

function preferredRecording(group: Set<string>) {
  if (group === lastGroup) return lastPreferred;
  let best: Stored | undefined;
  for (const key of group) {
    const item = stored.get(key);
    if (!item) continue;
    const sealed = !!item.coverage.sealed;
    if (!best || (sealed !== !!best.coverage.sealed ? sealed : item.coverage.frames > best.coverage.frames)) best = item;
  }
  lastGroup = group;
  lastPreferred = best;
  return best;
}

// Each complete recording owns its own audio. Partial recordings keep theirs
// until a complete sibling is available.
function resolvedKey(uri: string, own: Stored | undefined, best: Stored | undefined) {
  return own && (own.coverage.sealed || !best?.coverage.sealed) ? uri : best?.key ?? uri;
}

export function recordingKey(uri: string) {
  const own = stored.get(uri);
  if (own?.coverage.sealed) return uri;
  const group = releases.get(codes.get(uri) ?? "");
  return group && group.size > 1 ? resolvedKey(uri, own, preferredRecording(group)) : uri;
}

export function recordingAliases(key: string) {
  const group = releases.get(codes.get(key) ?? "");
  if (!group || group.size < 2) return [key];
  const best = preferredRecording(group);
  const aliases: string[] = [];
  for (const uri of group) {
    if (resolvedKey(uri, stored.get(uri), best) === key) aliases.push(uri);
  }
  return aliases;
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
  const changes: RecordingCode[] = [];
  for (const song of songs) {
    const code = normalizeIsrc(song.isrc);
    if (code && catalogueTrack.test(song.uri)) remember(song.uri, code, changes);
  }
  saveCodes(changes);
  if (!stored.size) return;
  const rows = songs.filter(song => (unindexed.size > 0 || !codes.has(song.uri)) &&
    catalogueTrack.test(song.uri) && !stored.get(recordingKey(song.uri))?.coverage.sealed);
  if (!rows.length) return;
  const records = [...stored.values()].filter(item => catalogueTrack.test(item.key));
  if (!records.length) return;

  const titles: string[] = [], first: string[] = [], rest: string[] = [];
  const groups = [titles, first, rest];
  let rowPriority, recordingPriority;
  for (const item of records) {
    if (codes.has(item.key)) continue;
    rowPriority ??= lookupPriority(rows, song => song.title);
    groups[rowPriority(item.track?.title, item.duration)].push(item.key);
  }
  for (const song of rows) {
    if (codes.has(song.uri)) continue;
    recordingPriority ??= lookupPriority(records, item => item.track?.title);
    groups[recordingPriority(song.title, song.duration)].push(song.uri);
  }
  await identify([...titles, ...first, ...rest], signal);
}

export async function resolveRecording(uri: string, duration?: number) {
  if (!host || !catalogueTrack.test(uri)) return uri;
  await ready();
  const key = recordingKey(uri);
  if (stored.get(key)?.coverage.sealed) {
    if (!codes.has(uri)) void identify([uri]);
    return key;
  }
  const playing = host.track();
  const current = playing && uri === "spotify:track:" + playing.id;
  const song = { uri, duration: duration || (current ? host.duration() : undefined), title: current ? playing.title : undefined };
  const known = current && normalizeIsrc(playing.isrc);
  if (known) remember(uri, known);
  else if (!codes.has(uri)) await identify([uri]);
  if (unindexed.size && codes.has(uri) && !stored.get(recordingKey(uri))?.coverage.sealed) {
    // Join pending lookups for likely matches before starting a second copy.
    await identify([...unindexed].filter(key => candidate(song, stored.get(key)!)));
    if (!backfill && unindexed.size) {
      const remaining = [...unindexed].filter(key => !pending.has(key));
      if (remaining.length) backfill = identify(remaining).finally(() => { backfill = undefined; });
    }
  }
  return recordingKey(uri);
}
