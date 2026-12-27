import { databaseOpener, transactionDone } from "./indexed-db";
export const motionArtworkBudget = 2_000_000_000;
const storeName = "covers";
export type MotionArtworkTrack = { uri: string; title: string; artists: string; album?: string; cover?: string };
type Entry = { key: string; blob: Blob; usedAt: number; track?: MotionArtworkTrack };

const openCache = databaseOpener("lyssna-motion-artwork", db => db.createObjectStore(storeName, { keyPath: "key" }));

export async function readStoredMotionArtwork(key: string, { track, touch = true }: { track?: MotionArtworkTrack; touch?: boolean } = {}) {
  const db = await openCache();
  const transaction = db.transaction(storeName, touch ? "readwrite" : "readonly");
  const done = transactionDone(transaction);
  const store = transaction.objectStore(storeName);
  const request = store.get(key);
  if (touch) request.onsuccess = () => {
    const entry: Entry | undefined = request.result;
    if (entry && (Date.now() - entry.usedAt > 60_000 || (!entry.track && track))) {
      store.put({ ...entry, usedAt: Date.now(), track: entry.track ?? track });
    }
  };
  await done;
  return (request.result as Entry | undefined)?.blob;
}

export async function saveMotionArtwork(key: string, blob: Blob, track?: MotionArtworkTrack) {
  if (blob.size > motionArtworkBudget) return;
  return editCovers(store => {
    const request = store.getAll();
    request.onsuccess = () => {
      const entries = request.result as Entry[];
      // Replacing a cover keeps its metadata and releases its old bytes.
      let previous: Entry | undefined;
      let bytes = blob.size;
      for (const entry of entries) {
        if (entry.key === key) previous = entry;
        else bytes += entry.blob.size;
      }
      if (bytes > motionArtworkBudget) {
        entries.sort((a, b) => a.usedAt - b.usedAt);
        for (const entry of entries) {
          if (bytes <= motionArtworkBudget) break;
          if (entry === previous) continue;
          store.delete(entry.key);
          bytes -= entry.blob.size;
        }
      }
      store.put({ key, blob, usedAt: Date.now(), track: previous?.track ?? track } satisfies Entry);
    };
  });
}

async function storedCovers() {
  const db = await openCache();
  const transaction = db.transaction(storeName);
  const done = transactionDone(transaction);
  const request = transaction.objectStore(storeName).getAll();
  await done;
  return request.result as Entry[];
}

export async function cachedMotionArtworkBytes() {
  return (await storedCovers()).reduce((total, entry) => total + entry.blob.size, 0);
}

export async function listStoredMotionArtwork() {
  return (await storedCovers()).sort((a, b) => b.usedAt - a.usedAt)
    .map(({ key, blob, track, usedAt }) => ({ key, bytes: blob.size, track, usedAt }));
}

async function editCovers(edit: (store: IDBObjectStore) => void) {
  const db = await openCache();
  const transaction = db.transaction(storeName, "readwrite");
  const done = transactionDone(transaction);
  edit(transaction.objectStore(storeName));
  await done;
}

export const deleteStoredMotionArtwork = (key: string) => editCovers(store => store.delete(key));
export const clearStoredMotionArtwork = () => editCovers(store => store.clear());
