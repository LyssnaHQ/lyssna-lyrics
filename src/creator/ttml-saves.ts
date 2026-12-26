import { localDate } from "../local-date";
import { readLocal, tryReadLocal, tryWriteLocal } from "../local-storage";
import { isPacked, packText, unpackText } from "./pack-text";
import type { CreatorLine, MetaEntry } from "./ttml-creator-model";
import type { Track } from "./types";
import type { AppleOriginal } from "../lyssna/types";
import type { ReviewRevision } from "./review-editor";

// Like amll-ttml-tool's autosave: the latest state per song plus a few dated
// versions. The latest state stays in localStorage so it is written
// synchronously and survives the window closing mid-edit.
const DRAFT_PREFIX = "lyssna.ttml-draft.";
const VERSION_LIMIT = 10;
const VERSION_INTERVAL_MS = 10 * 60_000;

interface Draft {
  lines: CreatorLine[];
  text: string;
  metadata?: MetaEntry[];
  appleOriginal?: AppleOriginal;
  assist?: import("./assist").DraftAssist;
  review?: ReviewRevision;
  automationPaused?: boolean;
  savedAt?: number;
  song?: Track;
}
export interface SavedSong {
  uri: string;
  savedAt?: number;
  song?: Track;
  lines: number;
}
export interface DraftVersion {
  id?: number;
  uri: string;
  savedAt: number;
  lines: CreatorLine[];
  text: string;
  metadata?: MetaEntry[];
  appleOriginal?: AppleOriginal;
  assist?: import("./assist").DraftAssist;
}

export const draftContent = (
  lines: CreatorLine[],
  text: string,
  metadata: MetaEntry[] | undefined,
) => JSON.stringify({ lines, text, metadata });

const serializedLines = new WeakMap<CreatorLine, string>();
function serializedLine(line: CreatorLine) {
  let text = serializedLines.get(line);
  if (text === undefined) {
    text = JSON.stringify(line);
    serializedLines.set(line, text);
  }
  return text;
}

export function sameDraftLines(left: CreatorLine[], right: CreatorLine[]) {
  return left === right || (left.length === right.length &&
    left.every((line, index) => line === right[index] ||
      serializedLine(line) === serializedLine(right[index])));
}

export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  try {
    const draft = JSON.parse(unpackText(raw)) as Draft;
    return Array.isArray(draft.lines) && typeof draft.text === "string"
      ? draft
      : null;
  } catch {
    return null;
  }
}

// Keep the latest edit across track switches if Spotify denies a write.
const unsaved = new Map<string, string | null>();
export const hasUnsavedDraft = (uri: string) => unsaved.has(uri);
export const draftSnapshot = (uri: string) => unsaved.has(uri) ? unsaved.get(uri)! : tryReadLocal(DRAFT_PREFIX + uri);
export const loadDraft = (uri: string) => parseDraft(draftSnapshot(uri));

const draftChanges = new Set<(uri: string) => void>();
export function watchDraft(uri: string, update: () => void) {
  const changed = (song: string) => { if (song === uri) update(); };
  const stored = (event: StorageEvent) => {
    if (event.key === null || event.key === DRAFT_PREFIX + uri) update();
  };
  draftChanges.add(changed);
  window.addEventListener("storage", stored);
  return () => {
    draftChanges.delete(changed);
    window.removeEventListener("storage", stored);
  };
}

function compactOtherDrafts(currentKey: string) {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(DRAFT_PREFIX) || key === currentKey) continue;
      const raw = readLocal(key);
      if (!raw || isPacked(raw)) continue;
      const packed = packText(raw);
      if (packed.length < raw.length && unpackText(packed) === raw) tryWriteLocal(key, packed);
    }
  } catch {
    // Retry the current draft even when other entries are inaccessible.
  }
}

type DraftWrite = Omit<Draft, "lines" | "text" | "metadata"> & { content: string; savedAt: number };

// The dirty check already serialized lines, text and metadata. Join the
// two nonempty JSON objects without walking every timed unit a second time.
// Keep the flat storage format readable by earlier plugin versions.
function serializeDraft({ content, ...details }: DraftWrite) {
  return content.slice(0, -1) + "," + JSON.stringify(details).slice(1);
}

export function writeDraft(uri: string, draft: DraftWrite | null) {
  const key = DRAFT_PREFIX + uri;
  const raw = draft ? serializeDraft(draft) : null;
  let saved = tryWriteLocal(key, raw);
  if (!saved && raw) {
    const packed = packText(raw);
    const smaller = packed.length < raw.length && unpackText(packed) === raw;
    saved = smaller && tryWriteLocal(key, packed);
    if (!saved) {
      compactOtherDrafts(key);
      saved = tryWriteLocal(key, smaller ? packed : raw);
    }
  }
  if (saved) unsaved.delete(uri);
  else unsaved.set(uri, raw);
  draftChanges.forEach(changed => changed(uri));
  return saved;
}

export function listDrafts(): SavedSong[] {
  const songs: SavedSong[] = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(DRAFT_PREFIX)) continue;
      const draft = parseDraft(readLocal(key));
      if (!draft) continue;
      songs.push({
        uri: key.slice(DRAFT_PREFIX.length),
        savedAt: draft.savedAt,
        song: draft.song,
        lines: draft.lines.length,
      });
    }
  } catch {
    return songs;
  }
  return songs.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
}

export function newVersionDue(
  last: number | undefined,
  now: number,
  leaving: boolean,
) {
  return leaving || last === undefined || now - last >= VERSION_INTERVAL_MS;
}

/** Ids of versions past the newest `limit`. */
function staleVersions(versions: DraftVersion[], limit = VERSION_LIMIT) {
  return [...versions]
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(limit)
    .flatMap((version) => (version.id === undefined ? [] : [version.id]));
}

const saveTime = localDate({ hour: "numeric", minute: "2-digit" });
const saveDay = localDate({ day: "numeric", month: "short" });
const saveDate = localDate({ day: "numeric", month: "short", year: "numeric" });

export function savedLabel(savedAt: number, now = Date.now()) {
  const date = new Date(savedAt);
  const today = new Date(now);
  // Intl.format throws on corrupt timestamps. Preserve the old Date labels.
  if (!Number.isFinite(date.getTime())) return Number.isFinite(today.getTime()) ? `${date}, ${date}` : String(date);
  const time = saveTime(date);
  const sameYear = date.getFullYear() === today.getFullYear();
  if (sameYear && date.getMonth() === today.getMonth() && date.getDate() === today.getDate()) return time;
  return `${sameYear ? saveDay(date) : saveDate(date)}, ${time}`;
}

let database: Promise<IDBDatabase> | undefined;
function openVersions() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lyssna-ttml-saves", 1);
    request.onupgradeneeded = () =>
      request.result
        .createObjectStore("versions", { keyPath: "id", autoIncrement: true })
        .createIndex("uri", "uri");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = undefined;
      reject(new Error("TTML save history is unavailable"));
    };
  }));
}

function done(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export async function listVersions(uri: string): Promise<DraftVersion[]> {
  const db = await openVersions();
  const versions = await new Promise<DraftVersion[]>((resolve, reject) => {
    const request = db
      .transaction("versions")
      .objectStore("versions")
      .index("uri")
      .getAll(uri);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return versions.sort((a, b) => b.savedAt - a.savedAt);
}

export async function addVersion(version: DraftVersion) {
  const db = await openVersions();
  const transaction = db.transaction("versions", "readwrite");
  transaction.objectStore("versions").add(version);
  await done(transaction);
  const stale = staleVersions(await listVersions(version.uri));
  if (!stale.length) return;
  const pruning = db.transaction("versions", "readwrite");
  for (const id of stale) pruning.objectStore("versions").delete(id);
  await done(pruning);
}

export async function deleteSaves(uri: string) {
  if (!writeDraft(uri, null)) throw new Error("Could not remove the saved draft.");
  const versions = await listVersions(uri).catch(() => []);
  if (!versions.length) return;
  const db = await openVersions();
  const transaction = db.transaction("versions", "readwrite");
  for (const version of versions)
    if (version.id !== undefined)
      transaction.objectStore("versions").delete(version.id);
  await done(transaction);
}
