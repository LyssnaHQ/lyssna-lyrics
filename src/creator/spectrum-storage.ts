export const LIVE_TILE_MS = 5_000;
export const LIVE_SAMPLE_MS = 5;
export const LIVE_COLUMNS = LIVE_TILE_MS / LIVE_SAMPLE_MS;
export const LIVE_ROWS = 512;
export const MEASURED_COLUMN = 1;
export const INTERPOLATED_COLUMN = 2;
export const AMPLITUDE_COLUMN = 4;

export type LiveTile = {
  uri: string;
  index: number;
  levels: Uint16Array;
  filled: Uint8Array;
};

const databases = new Map<string, Promise<IDBDatabase>>();
const formats = [
  "lyssna-ttml-live-spectrum-detail",
  "lyssna-ttml-live-spectrum-hd",
  "lyssna-ttml-live-spectrum",
];
function openSpectrum(name: string) {
  const cached = databases.get(name);
  if (cached) return cached;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("tiles", { keyPath: ["uri", "index"] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      databases.delete(name);
      reject(request.error);
    };
  });
  databases.set(name, opening);
  return opening;
}

function range(uri: string, first = 0, last = Number.MAX_SAFE_INTEGER) {
  return IDBKeyRange.bound([uri, first], [uri, last]);
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function hasLiveSpectrum(uri: string) {
  const keys = await Promise.all(formats.map(async (name) => {
    const db = await openSpectrum(name);
    return result(db.transaction("tiles").objectStore("tiles").getKey(range(uri)));
  }));
  return keys.some(Boolean);
}

export async function readLiveTiles(uri: string, first: number, last: number): Promise<LiveTile[]> {
  const recordings = await Promise.all(formats.map(async (name) => {
    const db = await openSpectrum(name);
    return result<LiveTile[]>(db.transaction("tiles").objectStore("tiles").getAll(range(uri, first, last)));
  }));
  const tiles = new Map<number, LiveTile>();
  for (const recording of recordings) {
    for (const tile of recording) {
      const existing = tiles.get(tile.index);
      tiles.set(tile.index, existing ? mergeLiveTile(existing, tile) : tile);
    }
  }
  return [...tiles.values()].sort((left, right) => left.index - right.index);
}

export const liveSpectrumCleared = "lyssna-lyrics:spectrograms-cleared";
const legacyCleanupKey = "lyssna-lyrics.v1.legacy-spectrograms-cleared";

async function clearLiveSpectrograms() {
  await Promise.all(formats.map(async (name) => {
    const db = await openSpectrum(name);
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("tiles", "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore("tiles").clear();
    });
  }));
  window.dispatchEvent(new Event(liveSpectrumCleared));
}

export async function clearLegacySpectrogramsOnUpgrade() {
  const clear = async () => {
    if (localStorage.getItem(legacyCleanupKey)) return;
    await clearLiveSpectrograms();
    localStorage.setItem(legacyCleanupKey, "1");
  };
  if (navigator.locks) await navigator.locks.request(legacyCleanupKey, clear);
  else await clear();
}

function fillsColumn(existing: number, incoming: number) {
  // Keep the first measured column so a fresh capture clock cannot move it.
  return !!incoming && !(existing & MEASURED_COLUMN) &&
    (!existing || !!(incoming & MEASURED_COLUMN) || (incoming & AMPLITUDE_COLUMN) > (existing & AMPLITUDE_COLUMN));
}

export function mergeLiveTile(target: LiveTile, update: LiveTile) {
  const columns = target.filled.length;
  const incomingColumns = update.filled.length;
  if (columns < incomingColumns) {
    // Promote the preview buffer only. The previous recording stays in its own store.
    const promoted = { ...target, levels: new Uint16Array(update.levels.length), filled: new Uint8Array(incomingColumns) };
    mergeLiveTile(promoted, update);
    return mergeLiveTile(promoted, target);
  }

  const rows = target.levels.length / columns;
  const incomingRows = update.levels.length / incomingColumns;
  if (columns !== incomingColumns) {
    for (let column = 0; column < columns; column++) {
      const source = Math.floor(column * incomingColumns / columns);
      if (target.filled[column] || !update.filled[source]) continue;
      target.filled[column] = INTERPOLATED_COLUMN | (update.filled[source] & AMPLITUDE_COLUMN);
      for (let row = 0; row < rows; row++) {
        target.levels[row * columns + column] = update.levels[Math.floor(row * incomingRows / rows) * incomingColumns + source];
      }
    }
    return target;
  }

  for (let column = 0; column < columns; column++) {
    if (!fillsColumn(target.filled[column], update.filled[column])) continue;
    target.filled[column] = update.filled[column];
    for (let row = 0; row < rows; row++) {
      const offset = row * columns + column;
      target.levels[offset] = update.levels[offset];
    }
  }
  return target;
}
