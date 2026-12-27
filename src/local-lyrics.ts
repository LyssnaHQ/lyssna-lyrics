import { databaseOpener, requestResult } from "./indexed-db";
import { exceedsUtf8Limit } from "./utf8-limit";
import { downloadBlob } from "./download";
import type { TransferLyrics } from "./lyssna/transfer-format";
import { fromLrc } from "./lrc";
import { parseLocalTtml } from "./ttml-reader";
import { isSongUri, spotifySongUri } from "./spotify-song";

export { parseLocalTtml, ttmlLinesInSourceOrder } from "./ttml-reader";
export { preserveLocalTtmlBounds, replaceLocalTtmlWords } from "./ttml-edits";

export const lyricsChanged = "lyssna-lyrics:lyrics";
export type LoadMode = "persistent" | "temporary" | "session";
const session = new Map<string, TransferLyrics>();
let temporary: TransferLyrics | undefined;
const openDatabase = databaseOpener("lyssna-lyrics-local", db => db.createObjectStore("ttml", { keyPath: "uri" }));

async function read<T>(get: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  return requestResult(get(db.transaction("ttml").objectStore("ttml")));
}

async function write(change: (store: IDBObjectStore) => void) {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("ttml", "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Could not save lyrics."));
    change(transaction.objectStore("ttml"));
  });
}

export function listLocalLyrics(): Promise<TransferLyrics[]> {
  return read((store) => store.getAll());
}

const plainLrc = (text: string) => text.replace(/^\s*\[[a-z]+:[^\]\r\n]*\][\t ]*$/gim, "");

function readImport(entry: TransferLyrics, duration: number) {
  if (entry.kind === "ttml") return parseLocalTtml(entry.text);
  if (entry.kind === "lrc") {
    const result = fromLrc("Imported LRC", entry.text, plainLrc(entry.text), duration);
    if (result) return result;
  }
  throw new Error("Choose a TTML or LRC file with lyric lines.");
}

export async function readLocalLyrics(trackId: string, duration: number) {
  const uri = spotifySongUri(trackId);
  const entry = (temporary?.uri === uri ? temporary : session.get(uri)) ??
    await read<TransferLyrics | undefined>((store) => store.get(uri));
  return entry && readImport(entry, duration);
}

export function hasActiveLyricImport(trackId: string) {
  const uri = spotifySongUri(trackId);
  return temporary?.uri === uri || session.has(uri);
}

export function hasTemporaryTtml(trackId?: string) {
  return !!trackId && temporary?.kind === "ttml" && temporary.uri === spotifySongUri(trackId);
}

function validateImport(entry: TransferLyrics, previous?: TransferLyrics) {
  if (!isSongUri(entry.uri) || exceedsUtf8Limit(entry.text, 2_000_000)) {
    throw new Error("Choose a TTML or LRC file under 2 MB for a Spotify track.");
  }
  // Releases selected together can share one unmodified lyric file.
  if (previous && previous.kind === entry.kind && previous.text === entry.text) return;
  // Nonempty plain lyrics always pass the LRC fallback, even without timestamps.
  if (entry.kind === "lrc" && plainLrc(entry.text).trim()) return;
  readImport(entry, 0);
}

const notify = (uris: string[]) => window.dispatchEvent(new CustomEvent(lyricsChanged, {
  detail: uris.map(isSongUri),
}));

export function clearTemporaryLyrics(trackId?: string) {
  if (!trackId || temporary?.uri === spotifySongUri(trackId)) temporary = undefined;
}

export function keepTemporaryLyricsFor(trackId?: string) {
  if (temporary && (!trackId || temporary.uri !== spotifySongUri(trackId))) temporary = undefined;
}

export async function saveLocalLyrics(entries: TransferLyrics[]) {
  entries.forEach((entry, i) => validateImport(entry, i ? entries[i - 1] : undefined));
  await write((store) => { for (const entry of entries) store.put(entry); });
  for (const entry of entries) {
    session.delete(entry.uri);
    if (temporary?.uri === entry.uri) temporary = undefined;
  }
  notify(entries.map(({ uri }) => uri));
}

export async function loadLocalLyrics(entry: TransferLyrics, mode: LoadMode) {
  if (mode === "persistent") return saveLocalLyrics([entry]);
  validateImport(entry);
  if (mode === "temporary") temporary = entry;
  else {
    session.set(entry.uri, entry);
    if (temporary?.uri === entry.uri) temporary = undefined;
  }
  notify([entry.uri]);
}

export async function removeLocalLyrics(uri: string, reset = false) {
  await write((store) => { store.delete(uri); });
  if (reset) {
    session.delete(uri);
    if (temporary?.uri === uri) temporary = undefined;
  }
  notify([uri]);
}

export function downloadTtml(entry: TransferLyrics) {
  const blob = new Blob([entry.text], { type: entry.kind === "ttml" ? "application/ttml+xml" : "text/plain" });
  const name = [entry.name || entry.uri, entry.artists].filter(Boolean).join(" - ");
  downloadBlob(blob, `${name.replace(/[<>:"/\\|?*]/g, "_")}.${entry.kind}`);
}
