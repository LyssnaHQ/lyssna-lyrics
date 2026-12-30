import { onAbort } from "../listen";
import { databaseOpener, requestResult, transactionDone } from "../indexed-db";
import { hasVerifiedSeal, legacySampleRate, type RecordedSongInfo, type RecordingCoverage, type RecordingVersion, type TrackRecording } from "./recording-inventory";
import { opusSampleRate, type OpusRecording } from "./recording-opus";
import { combineTiles, type Range, type TileTiming } from "./recording-timeline";

export type RecordingTile = {
  uri: string; index: number; samples: Int16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>; ranges: Range[];
  opus?: Omit<OpusRecording, "bytes">;
};

export const tileBytes = (tile: RecordingTile) => tile.samples.byteLength +
  (tile.opus ? tile.opus.packetSizes.byteLength + tile.opus.description.byteLength : 0);

export const openRecording = databaseOpener("lyssna-ttml-recorded-audio", db => {
  db.createObjectStore("tiles", { keyPath: ["uri", "index"] });
  db.createObjectStore("tracks", { keyPath: "uri" });
});

export const tileRange = (uri: string, first = 0, last = Number.MAX_SAFE_INTEGER) => IDBKeyRange.bound([uri, first], [uri, last]);
// Older builds only read bare Spotify URIs, so they never treat compressed bytes as PCM.
export const opusUri = (uri: string) => `opus:${uri}`;
export const v3Uri = (uri: string) => "v3:" + uri;
export const upgradeUri = (uri: string) => "v4:" + uri;

// Queue the first request in the same turn that opens the transaction.
export function recordingWrite(db: IDBDatabase) {
  const transaction = db.transaction(["tiles", "tracks"], "readwrite");
  const done = transactionDone(transaction);
  const tiles = transaction.objectStore("tiles");
  const tracks = transaction.objectStore("tracks");
  return { transaction, done, tiles, tracks };
}

export function deleteRecordingEntries({ tiles, tracks }: ReturnType<typeof recordingWrite>, uri: string) {
  const compact = opusUri(uri);
  tiles.delete(tileRange(uri));
  tiles.delete(tileRange(compact));
  tracks.delete(uri);
  tracks.delete(compact);
}

function recordingKeys(uri: string) {
  const v3 = v3Uri(uri);
  return [uri, opusUri(uri), v3, opusUri(v3), upgradeUri(uri)];
}

export function trackCoverage(uri: string, raw?: TrackRecording, compact?: TrackRecording): RecordingCoverage {
  return {
    uri, version: raw?.version ?? compact?.version ?? 1, frames: (raw?.frames ?? 0) + (compact?.frames ?? 0),
    sampleRate: compact?.sampleRate ?? raw?.sampleRate ?? legacySampleRate,
    sealed: hasVerifiedSeal(raw) || hasVerifiedSeal(compact),
  };
}

type Location = {
  key: string;
  raw?: TrackRecording;
  compact?: TrackRecording;
  legacy?: RecordingCoverage;
  current?: TrackRecording;
};

const physical = (uri: string) => uri.startsWith("v4:") || uri.startsWith("v3:");

// Bare keys can contain V1, V2 or V3. A separate V3 key was used for
// in-progress upgrades and survives after the original is removed.
// Reuse the metadata read to choose the key in the same transaction.
export async function recordingLocation(store: IDBObjectStore, uri: string, latest = false, metadata: "key" | "raw" | "all" = "all"): Promise<Location> {
  const direct = physical(uri);
  if (direct && metadata === "key") return { key: uri };
  const keys = direct ? [uri] : recordingKeys(uri);
  const key = keys[keys.length - 1];
  if (metadata === "all") keys.push(opusUri(key));
  // Issue the requests first. A synchronous transaction abort on a later
  // get must not leave earlier promises outside the rejection handler.
  const requests: IDBRequest<TrackRecording | undefined>[] = keys.map(id => store.get(id));
  const records = await Promise.all(requests.map(requestResult));
  if (direct) return { key, raw: records[0], compact: records[1], current: records[0] };
  const [base, encoded, v3, encodedV3, raw, compact] = records;
  const location: Location = { key, raw, compact, current: raw };
  if (hasVerifiedSeal(raw) || !(base || encoded || v3 || encodedV3)) return location;
  const older = base || encoded ? { key: uri, raw: base, compact: encoded }
    : { key: v3Uri(uri), raw: v3, compact: encodedV3 };
  if (!latest) return { ...older, current: raw };
  location.legacy = trackCoverage(uri, older.raw, older.compact);
  return location;
}

export function tileReader(db: IDBDatabase) {
  const transaction = db.transaction(["tracks", "tiles"]);
  return { tracks: transaction.objectStore("tracks"), tiles: transaction.objectStore("tiles") };
}

// Only 48 kHz timelines can use Opus. Keep both reads in the same snapshot.
export function readTileSets(tiles: IDBObjectStore, key: string, rate = opusSampleRate, first?: number, last?: number) {
  const pcm = tiles.getAll(tileRange(key, first, last));
  const encoded = rate === opusSampleRate && tiles.getAll(tileRange(opusUri(key), first, last));
  return Promise.all([requestResult<RecordingTile[]>(pcm), encoded ? requestResult<RecordingTile[]>(encoded) : []]);
}

// The main thread resolves aliases before sending a storage URI to a worker.
export async function readRecordedTilesByKey(uri: string, first: number, last: number, signal?: AbortSignal) {
  const db = await openRecording();
  signal?.throwIfAborted();
  const { tracks, tiles } = tileReader(db);
  // Each read has its own transaction. A seek can discard a full batch
  // of audio while metadata or tile data is still in flight.
  const removeAbort = onAbort(signal, () => {
    try { tracks.transaction.abort(); }
    catch { /* A completed transaction can no longer be cancelled. */ }
  });
  try {
    const { key, raw, compact } = await recordingLocation(tracks, uri);
    const sampleRate = raw?.frames ? raw.sampleRate ?? legacySampleRate : compact?.sampleRate ?? legacySampleRate;
    const version: RecordingVersion = raw?.version ?? compact?.version ?? 1;
    const [pcm, encoded] = await readTileSets(tiles, key, sampleRate, first, last);
    signal?.throwIfAborted();
    return { version, sampleRate, tiles: combineTiles(pcm, encoded, sampleRate) };
  } finally { removeAbort(); }
}

// Release each audio buffer as the cursor advances. A visitor can reject
// the entire scan early by returning false. Never return partial timings.
export function readTileTimings(
  store: IDBObjectStore, uri: string,
  visit?: (tile: RecordingTile) => void | false, direction: "next" | "prev" = "next",
) {
  return new Promise<TileTiming[]>((resolve, reject) => {
    const timings: TileTiming[] = [];
    const request = store.openCursor(tileRange(uri), direction);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { resolve(timings); return; }
      const tile = cursor.value as RecordingTile;
      if (visit?.(tile) === false) { resolve([]); return; }
      const { index, ranges } = tile;
      timings.push({ index, ranges });
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

export async function recordedTileBoundsByKey(uri: string) {
  const { tracks, tiles } = tileReader(await openRecording());
  const { key } = await recordingLocation(tracks, uri, false, "key");
  const edges = await Promise.all([tileRange(key), tileRange(opusUri(key))].flatMap(range => [
    tiles.openKeyCursor(range),
    tiles.openKeyCursor(range, "prev"),
  ]).map(requestResult));
  let first = Infinity, last = -Infinity;
  for (const edge of edges) {
    if (!edge) continue;
    const index = (edge.key as [string, number])[1];
    first = Math.min(first, index);
    last = Math.max(last, index);
  }
  if (first <= last) return { first, last };
}

// Writes always use the latest key, even with older playable audio.
export const recordingWriteKey = (uri: string) => physical(uri) ? uri : upgradeUri(uri);

export async function trackRecords() {
  const db = await openRecording();
  return requestResult<TrackRecording[]>(db.transaction("tracks").objectStore("tracks").getAll());
}

// Labels live on the same records as the audio, so deleting a recording
// also removes its cache across PCM, Opus and upgraded timelines.
export async function clearRecordedSongDetails() {
  const db = await openRecording();
  const tx = db.transaction("tracks", "readwrite");
  const request = tx.objectStore("tracks").openCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    const record: TrackRecording = cursor.value;
    if (record.track) {
      delete record.track;
      cursor.update(record);
    }
    cursor.continue();
  };
  await transactionDone(tx);
}

// Add missing labels or codes across every stored format. Never rewrite
// the audio tiles, overwrite existing metadata or change the recording date.
async function cacheMetadata<T extends { uri: string }, K extends "track" | "isrc">(
  items: T[], field: K, value: (item: T) => NonNullable<TrackRecording[K]>,
) {
  const db = await openRecording();
  const tx = db.transaction("tracks", "readwrite");
  const store = tx.objectStore("tracks");
  for (const item of items) {
    for (const key of recordingKeys(item.uri)) {
      const read = store.get(key);
      read.onsuccess = () => {
        const record: TrackRecording | undefined = read.result;
        if (record && !record[field]) store.put({ ...record, [field]: value(item) });
      };
    }
  }
  await transactionDone(tx);
}

export const cacheRecordedSongs = (songs: RecordedSongInfo[]) => cacheMetadata(songs, "track", song => song);
export type RecordingCode = { uri: string; isrc: string };
export const cacheRecordingCodes = (codes: RecordingCode[]) => cacheMetadata(codes, "isrc", item => item.isrc);
