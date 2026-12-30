import { isString } from "../value-types";
import { ignoreFailure } from "../ignore-failure";
import { removeLocal, readLocalJson, writeLocalJson } from "../local-storage";
import { catalogueTrack } from "../spotify-song";
import { listen } from "../listen";
import { normalizeIsrc } from "../spotify-track-metadata";
import type { RecordingCode } from "./recording-store";

export type Stored = {
  key: string;
  duration?: number;
  isrc?: string;
  track?: { title: string };
  coverage: { sealed?: boolean; frames: number };
};

const stored = new Map<string, Stored>();
const unindexed = new Set<string>();
const deferred = new Set<string>();
export const storedRecordings: ReadonlyMap<string, Stored> = stored;
export const missingRecordingCodes: ReadonlySet<string> = unindexed;

// A single release owns the URI list and preferred recording across both indexes.
// null means no stored audio, undefined asks for a rescan after a recording changes.
type Group = string[] | Set<string>;
type Release = { code: string; tracks: string | Group; preferred: Stored | null | undefined };
const byUri = new Map<string, Release>();
const byCode = new Map<string, Release>();
const matches = new EventTarget();
const aliasCache = "lyssna:recording-releases";
let cacheTimer: ReturnType<typeof setTimeout> | undefined;
const aliasLimit = 512;
export const lookupBatchSize = 50;
let persist: ((changes: RecordingCode[]) => Promise<void>) | undefined;

export function setRecordingWriter(save: typeof persist) {
  persist = save;
}

// A delete or a newer save can finish while the initial list is loading.
let changedWhileLoading: Set<string> | undefined;

export async function restoreRecordings(load: () => Promise<Stored[]>) {
  const changed = changedWhileLoading = new Set<string>();
  let items: Stored[];
  try {
    items = await load();
    if (!changedWhileLoading) return;
  } finally { changedWhileLoading = undefined; }
  for (const item of items) if (!changed.has(item.key)) indexRecording(item);
  try {
    const aliases = readLocalJson(aliasCache, []);
    for (const [uri, code] of aliases) {
      if (catalogueTrack.test(uri) && isString(code) && normalizeIsrc(code) === code &&
          byCode.has(code) && !byUri.has(uri)) remember(uri, code);
    }
  } catch { /* Resolve missing codes through Spotify. */ }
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
    let next = 0;
    for (const key of stored.keys()) {
      const release = byUri.get(key);
      if (!release) continue;
      const group = siblings(release);
      if (!group) continue;
      const { code } = release;
      // A pair with any aliases has just one stored key.
      if (groupSize(group) > 2) {
        if (visited.has(code)) continue;
        visited.add(code);
      }
      for (const uri of group) {
        if (stored.has(uri)) continue;
        if (next === aliasLimit) next = 0;
        const pair = aliases[next++];
        if (pair) {
          pair[0] = uri;
          pair[1] = code;
        } else aliases.push([uri, code]);
      }
    }
    // Unroll the last slots in the same order the siblings were discovered.
    if (next < aliases.length) aliases.push(...aliases.splice(0, next));
    try {
      if (aliases.length) writeLocalJson(aliasCache, aliases);
      else removeLocal(aliasCache);
    } catch { /* Storage may be full. */ }
  }, 500);
}

function groupSize(group: Group) {
  return Array.isArray(group) ? group.length : group.size;
}

function siblings({ tracks }: Release) {
  if (typeof tracks !== "string" && groupSize(tracks) > 1) return tracks;
}

// A single track stays inline. Size small arrays exactly, then let longer
// lists grow in place. Each URI leaves its old group before it joins a new one.
function addTrack(code: string, uri: string, audio?: Stored) {
  let release = byCode.get(code);
  if (!release) {
    release = { code, tracks: uri, preferred: audio ?? null };
    byCode.set(code, release);
  } else {
    const { tracks } = release;
    if (typeof tracks === "string") release.tracks = [tracks, uri];
    else if (!Array.isArray(tracks)) tracks.add(uri);
    else if (tracks.length < 8) release.tracks = tracks.concat(uri);
    else tracks.push(uri);
    if (audio) release.preferred = undefined;
  }
  byUri.set(uri, release);
  return release;
}

function removeTrack(release: Release, uri: string) {
  const { tracks } = release;
  if (typeof tracks === "string") release.tracks = [];
  else if (!Array.isArray(tracks)) tracks.delete(uri);
  else if (tracks.length <= 32) tracks.splice(tracks.indexOf(uri), 1);
  else {
    // Pay for a set only when a large group actually needs corrections.
    release.tracks = new Set(tracks);
    release.tracks.delete(uri);
  }
  if (release.preferred?.key === uri) release.preferred = undefined;
}

// Keep metadata transactions bounded, even for large playlists.
export function saveCodes(changes: RecordingCode[]) {
  for (let i = 0; i < changes.length; i += lookupBatchSize) {
    const batch = changes.length <= lookupBatchSize ? changes : changes.slice(i, i + lookupBatchSize);
    void persist?.(batch).catch(ignoreFailure);
  }
}

export function remember(uri: string, code: string, changes?: RecordingCode[]) {
  if (unindexed.size) unindexed.delete(uri);
  const previous = byUri.get(uri);
  if (previous?.code === code) return;
  if (previous) removeTrack(previous, uri);
  const record = stored.get(uri);
  const release = addTrack(code, uri, record);
  if (record && !record.isrc) {
    record.isrc = code;
    const change = { uri, isrc: code };
    if (changes) changes.push(change);
    else saveCodes([change]);
  }
  const group = siblings(release);
  if (previous || (group && (record || preferredRecording(release, group)))) {
    cacheAliases();
    matches.dispatchEvent(new Event("change"));
  }
}

export function indexRecording(item: Stored) {
  const { key, duration, isrc, coverage } = item;
  changedWhileLoading?.add(key);
  const previous = stored.get(key);
  const release = byUri.get(key);
  const code = normalizeIsrc(isrc) ?? release?.code;
  stored.set(key, { key, duration: duration ?? previous?.duration, isrc: code,
    coverage: { frames: coverage.frames, sealed: coverage.sealed },
    track: item.track ? { title: item.track.title } : previous?.track });
  if (code) {
    if (release?.code !== code) return remember(key, code);
    release.preferred = undefined;
    if ((!previous || !!previous.coverage.sealed !== !!coverage.sealed) && siblings(release)) {
      cacheAliases();
      matches.dispatchEvent(new Event("change"));
    }
  } else if (!deferred.has(key) && catalogueTrack.test(key)) unindexed.add(key);
}

export function forgetRecording(uri?: string) {
  // A sibling with its own partial still has physical coverage after deletion.
  const cleared = uri ? [uri, ...recordingAliases(uri).filter(key => key !== uri && !stored.has(key))] : [];
  if (uri) {
    const release = byUri.get(uri);
    if (release?.preferred?.key === uri) release.preferred = undefined;
    changedWhileLoading?.add(uri);
    stored.delete(uri);
    unindexed.delete(uri);
  } else {
    for (const key of stored.keys()) {
      const release = byUri.get(key);
      if (release) release.preferred = null;
    }
    changedWhileLoading = undefined;
    stored.clear();
    unindexed.clear();
  }
  matches.dispatchEvent(new Event("change"));
  cacheAliases();
  return cleared;
}

// A fully indexed playlist needs no second pass unless saved audio is missing codes.
export function indexSongCodes(songs: { uri: string; isrc?: string }[]) {
  const changes: RecordingCode[] = [];
  let missing = false;
  for (const { uri, isrc } of songs) {
    const known = byUri.get(uri);
    if (isrc && known?.code !== isrc) {
      const code = normalizeIsrc(isrc);
      if (code && catalogueTrack.test(uri)) {
        remember(uri, code, changes);
        continue;
      }
    }
    if (!known) missing = true;
  }
  saveCodes(changes);
  return missing;
}

// During a failed lookup's cooldown, exclude the whole batch from the
// candidate scan. A late code or a deletion still wins over the timer.
export function deferRecordingCodes(uris: string[]) {
  if (!uris.length) return;
  for (const uri of uris) {
    deferred.add(uri);
    unindexed.delete(uri);
  }
  setTimeout(() => {
    for (const uri of uris) {
      deferred.delete(uri);
      if (stored.has(uri) && !byUri.has(uri)) unindexed.add(uri);
    }
  }, 60_000);
}

export const needsRecordingCode = (uri: string) => !byUri.has(uri) && !deferred.has(uri);
export const hasRecordingCode = (uri: string) => byUri.has(uri);
export const recordingCode = (uri: string) => byUri.get(uri)?.code;

function preferredRecording(release: Release, group: Group) {
  if (release.preferred !== undefined) return release.preferred;
  let best: Stored | null = null;
  for (const key of group) {
    const item = stored.get(key);
    if (!item) continue;
    const sealed = !!item.coverage.sealed;
    if (!best || (sealed !== !!best.coverage.sealed ? sealed : item.coverage.frames > best.coverage.frames)) best = item;
  }
  release.preferred = best;
  return best;
}

// Each complete recording owns its own audio. Partial recordings keep theirs
// until a complete sibling is available.
function resolvedKey(uri: string, best: Stored) {
  if (best.key === uri) return uri;
  const own = stored.get(uri);
  return own && (own.coverage.sealed || !best.coverage.sealed) ? uri : best.key;
}

export function recordingKey(uri: string) {
  if (!stored.size) return uri;
  const release = byUri.get(uri);
  if (!release || release.preferred === null) return uri;
  const group = siblings(release);
  if (!group) return uri;
  const best = preferredRecording(release, group);
  return best ? resolvedKey(uri, best) : uri;
}

export function recordingAliases(key: string) {
  if (!stored.size) return [key];
  const release = byUri.get(key);
  if (!release || release.preferred === null) return [key];
  const group = siblings(release);
  if (!group) return [key];
  const best = preferredRecording(release, group);
  if (!best) return [key];
  // Only the preferred recording can own another track's audio.
  if (best.key !== key) return resolvedKey(key, best) === key ? [key] : [];
  const aliases: string[] = [];
  for (const uri of group) {
    if (resolvedKey(uri, best) === key) aliases.push(uri);
  }
  return aliases;
}
