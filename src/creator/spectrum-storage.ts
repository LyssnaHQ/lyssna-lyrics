import { readLocal, writeLocal } from "../local-storage";
import { databaseOpener, requestResult, transactionDone } from "../indexed-db";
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

const formats = [
  "lyssna-ttml-live-spectrum-detail",
  "lyssna-ttml-live-spectrum-hd",
  "lyssna-ttml-live-spectrum",
].map(name => databaseOpener(name, db => db.createObjectStore("tiles", { keyPath: ["uri", "index"] })));

// These stores are read-only. Look up the formats that contain this
// song once, preserving their priority when merging overlapping tiles.
export async function liveFormats(uri: string) {
  try {
    const range = IDBKeyRange.bound([uri, 0], [uri, Number.MAX_SAFE_INTEGER]);
    const keys = await Promise.all(formats.map(async open => {
      const db = await open();
      return requestResult(db.transaction("tiles").objectStore("tiles").getKey(range));
    }));
    return formats.filter((_, index) => keys[index]);
  } catch {
    // An unavailable index must not suppress direct tile reads.
    return;
  }
}

export async function readLiveTile(uri: string, index: number, sources = formats) {
  if (!sources.length) return;
  const tiles = await Promise.all(sources.map(async open => {
    const db = await open();
    return requestResult<LiveTile | undefined>(db.transaction("tiles").objectStore("tiles").get([uri, index]));
  }));
  let result: LiveTile | undefined;
  for (const tile of tiles) {
    if (tile) result = result ? mergeLiveTile(result, tile) : tile;
  }
  return result;
}

export const liveSpectrumCleared = "lyssna-lyrics:spectrograms-cleared";
const legacyCleanupKey = "lyssna-lyrics.v1.legacy-spectrograms-cleared";

async function clearLiveSpectrograms() {
  await Promise.all(formats.map(async open => {
    const db = await open();
    const transaction = db.transaction("tiles", "readwrite");
    transaction.objectStore("tiles").clear();
    await transactionDone(transaction);
  }));
  window.dispatchEvent(new Event(liveSpectrumCleared));
}

export async function clearLegacySpectrogramsOnUpgrade() {
  const clear = async () => {
    if (readLocal(legacyCleanupKey)) return;
    await clearLiveSpectrograms();
    writeLocal(legacyCleanupKey, "1");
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
