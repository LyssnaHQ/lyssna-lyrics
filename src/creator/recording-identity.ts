import type { Host } from "../host";
import { normalizeIsrc } from "../spotify-track-metadata";

type Song = { uri: string; duration?: number; isrc?: string; title?: string };
type Stored = { key: string; duration?: number; isrc?: string; track?: { title: string }; coverage: { sealed?: boolean; frames: number } };
const catalog = /^spotify:track:([A-Za-z0-9]{22})$/;
const stored = new Map<string, Stored>();
const codes = new Map<string, string>();
const releases = new Map<string, Set<string>>();
const pending = new Map<string, Promise<void>>();
let host: Host | undefined;
let load: (() => Promise<Stored[]>) | undefined;
let loaded: Promise<void> | undefined;
let persist: ((key: string, code: string) => Promise<void>) | undefined;
let singlesUntil = 0;

// Keep the original storage URI. Workers get that URI from the main window,
// so existing recordings need neither a tile migration nor a second copy.
export function configureRecordingMatches(source: Host, list: () => Promise<Stored[]>, save: typeof persist) {
  host = source;
  load = list;
  persist = save;
}

function remember(uri: string, code: string) {
  if (codes.get(uri) === code) return;
  releases.get(codes.get(uri) ?? "")?.delete(uri);
  codes.set(uri, code);
  const group = releases.get(code) ?? new Set<string>();
  group.add(uri);
  releases.set(code, group);
  const record = stored.get(uri);
  if (record && !record.isrc) {
    record.isrc = code;
    void persist?.(uri, code).catch(() => {});
  }
}

export function indexRecording(item: Stored) {
  const { key, duration, isrc, coverage } = item;
  stored.set(key, { key, duration, isrc, coverage: { frames: coverage.frames, sealed: coverage.sealed },
    track: item.track ? { title: item.track.title } : stored.get(key)?.track });
  const code = normalizeIsrc(item.isrc);
  if (code) remember(item.key, code);
}

export function forgetRecording(uri?: string) {
  if (uri) stored.delete(uri);
  else stored.clear();
}

async function ready() {
  if (!load) return;
  await (loaded ??= load().then(items => items.forEach(indexRecording)).catch(() => { loaded = undefined; }));
}

// Only the primary recording code counts. Alternate IDs on a Spotify track
// can point at different audio, including clean and explicit versions.
async function lookup(source: Host, uris: string[], signal?: AbortSignal) {
  const ids = uris.map(uri => uri.slice("spotify:track:".length));
  if (uris.length > 1 && Date.now() >= singlesUntil) {
    const tracks = await source.lookupTracks(ids).catch(() => undefined);
    if (!tracks) singlesUntil = Date.now() + 60_000;
    tracks?.forEach((track, i) => {
      const code = normalizeIsrc(track?.external_ids?.isrc);
      if (code && track?.uri === uris[i]) remember(uris[i], code);
    });
  }
  for (let i = 0; i < uris.length && !signal?.aborted; i += 4) {
    await Promise.all(uris.slice(i, i + 4).map(async (uri, j) => {
      if (codes.has(uri)) return;
      const code = normalizeIsrc(await source.lookupIsrc(ids[i + j]).catch(() => undefined));
      if (code) remember(uri, code);
    }));
  }
}

async function identify(keys: string[], signal?: AbortSignal) {
  if (!host) return;
  const missing = [...new Set(keys)].filter(uri => catalog.test(uri) && !codes.has(uri));
  for (let start = 0; start < missing.length && !signal?.aborted;) {
    const batch = missing.slice(start, start + (Date.now() < singlesUntil ? 4 : 50));
    start += batch.length;
    const fresh = batch.filter(uri => !pending.has(uri) && !codes.has(uri));
    if (fresh.length) {
      const task = lookup(host, fresh, signal).finally(() => {
        for (const uri of fresh) {
          if (signal?.aborted || codes.has(uri)) pending.delete(uri);
          else setTimeout(() => pending.delete(uri), 60_000);
        }
      });
      for (const uri of fresh) pending.set(uri, task);
    }
    await Promise.all(batch.map(uri => pending.get(uri)));
  }
}

export const recordingCode = (uri: string) => codes.get(uri);

export function recordingKey(uri: string) {
  // Never hide or delete a separately saved copy from an older build.
  if (stored.has(uri)) return uri;
  const group = releases.get(codes.get(uri) ?? "");
  let best: Stored | undefined;
  if (group) for (const key of group) {
    const item = stored.get(key);
    if (!item) continue;
    if (!best || Number(!!item.coverage.sealed) > Number(!!best.coverage.sealed) ||
        (!!item.coverage.sealed === !!best.coverage.sealed && item.coverage.frames > best.coverage.frames)) best = item;
  }
  return best?.key ?? uri;
}

export function recordingAliases(key: string) {
  const group = releases.get(codes.get(key) ?? "");
  return group ? [...group].filter(uri => recordingKey(uri) === key) : [key];
}

// Duration and title only narrow metadata requests for unindexed releases.
// They never establish a match.
function candidate(song: Song, item: Stored) {
  return !song.duration || !item.duration || Math.abs(song.duration - item.duration) <= 2000 ||
    (!!song.title && song.title === item.track?.title);
}

export async function matchRecordingRows(songs: Song[], signal?: AbortSignal) {
  await ready();
  if (signal?.aborted) return;
  for (const song of songs) {
    const code = normalizeIsrc(song.isrc);
    if (code && catalog.test(song.uri) && !codes.has(song.uri)) remember(song.uri, code);
  }
  if (!stored.size) return;
  const records = [...stored.values()].filter(item => catalog.test(item.key));
  const rows = songs.filter(song => catalog.test(song.uri) && !stored.has(song.uri));
  if (!rows.length) return;
  const older = records.filter(item => !codes.has(item.key) && rows.some(song => candidate(song, item)));
  const possible = rows.filter(song => !codes.has(song.uri) && records.some(item => candidate(song, item)));
  await identify([...older.map(item => item.key), ...possible.map(song => song.uri)], signal);
}

export async function resolveRecording(uri: string, duration?: number) {
  if (!host || !catalog.test(uri)) return uri;
  await ready();
  if (codes.has(uri) && (stored.has(uri) || recordingKey(uri) !== uri)) return recordingKey(uri);
  const playing = host.track();
  const current = playing && uri === "spotify:track:" + playing.id;
  const song = { uri, duration: duration || (current ? host.duration() : undefined), title: current ? playing.title : undefined };
  const known = current && normalizeIsrc(playing.isrc);
  if (known) remember(uri, known);
  else if (stored.has(uri)) void identify([uri]);
  else await identify([uri]);
  if (!stored.has(uri) && codes.has(uri) && recordingKey(uri) === uri) {
    const unknown = [...stored.values()].filter(item => !codes.has(item.key) && candidate(song, item));
    await identify(unknown.map(item => item.key));
  }
  return recordingKey(uri);
}
