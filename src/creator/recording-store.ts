import { requestResult } from "../indexed-db";
import { hasVerifiedSeal, legacySampleRate, type RecordingCoverage, type TrackRecording } from "./recording-inventory";

let database: Promise<IDBDatabase> | undefined;
export function openRecording() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lyssna-ttml-recorded-audio", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("tiles", { keyPath: ["uri", "index"] });
      request.result.createObjectStore("tracks", { keyPath: "uri" });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
    request.onerror = () => { database = undefined; reject(request.error); };
  });
}

export const tileRange = (uri: string, first = 0, last = Number.MAX_SAFE_INTEGER) => IDBKeyRange.bound([uri, first], [uri, last]);
// Older builds only read bare Spotify URIs, so they never treat compressed bytes as PCM.
export const opusUri = (uri: string) => `opus:${uri}`;
export const v3Uri = (uri: string) => "v3:" + uri;
export const upgradeUri = (uri: string) => "v4:" + uri;

export function recordingKeys(uri: string) {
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
};

const physical = (uri: string) => uri.startsWith("v4:") || uri.startsWith("v3:");
export const latestKey = (uri: string) => physical(uri) ? uri : upgradeUri(uri);

// Bare keys can contain V1, V2 or V3. A separate V3 key was used for
// in-progress upgrades and survives after the original is removed.
// Reuse the metadata read to choose the key in the same transaction.
export async function recordingLocation(store: IDBObjectStore, uri: string, latest = false, withRecords = true): Promise<Location> {
  const read = (key: string) => requestResult<TrackRecording | undefined>(store.get(key));
  if (physical(uri)) {
    if (!withRecords) return { key: uri };
    const [raw, compact] = await Promise.all([read(uri), read(opusUri(uri))]);
    return { key: uri, raw, compact };
  }
  const keys = recordingKeys(uri);
  const key = upgradeUri(uri);
  if (withRecords) keys.push(opusUri(key));
  const [base, encoded, v3, encodedV3, raw, compact] = await Promise.all(keys.map(read));
  const current: Location = { key, raw, compact };
  if (hasVerifiedSeal(raw) || !(base || encoded || v3 || encodedV3)) return current;
  const older = base || encoded ? { key: uri, raw: base, compact: encoded }
    : { key: v3Uri(uri), raw: v3, compact: encodedV3 };
  if (!latest) return older;
  current.legacy = trackCoverage(uri, older.raw, older.compact);
  return current;
}

export async function latestLocation(uri: string) {
  const db = await openRecording();
  return recordingLocation(db.transaction("tracks").objectStore("tracks"), uri, true, false);
}
