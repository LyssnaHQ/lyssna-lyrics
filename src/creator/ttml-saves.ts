import { isString } from "../value-types";
import { databaseOpener, requestResult, transactionDone } from "../indexed-db";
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

// Creator edits replace changed lines. Keep an index for the latest save,
// so undo history does not keep every earlier serialization alive.
let serializedLines = new WeakMap<CreatorLine, string>();

function serializedLine(line: CreatorLine) {
  let text = serializedLines.get(line);
  if (text === undefined) {
    text = JSON.stringify(line);
    serializedLines.set(line, text);
  }
  return text;
}

export function draftContent(lines: CreatorLine[], text: string, metadata: MetaEntry[] | undefined) {
  const prefix = '{"lines":[';
  let rows = prefix;
  for (const line of lines) {
    // Preserve native array serialization for malformed legacy drafts.
    if (!line || typeof line !== "object") return JSON.stringify({ lines, text, metadata });
    if (rows.length > prefix.length) rows += ",";
    rows += serializedLine(line);
  }
  // Keep the original flat field order, including optional metadata.
  const content = rows + "]," + JSON.stringify({ text, metadata }).slice(1);
  // V8 can share the backing string with the saved draft. Slice all lines
  // again on each save so an unchanged row never pins an older snapshot.
  const current = new WeakMap<CreatorLine, string>();
  let at = prefix.length;
  for (const line of lines) {
    const end = at + serializedLine(line).length;
    current.set(line, content.slice(at, end));
    at = end + 1;
  }
  serializedLines = current;
  return content;
}

export function sameDraftLine(left: CreatorLine, right: CreatorLine) {
  return left === right || serializedLine(left) === serializedLine(right);
}

export function sameDraftLines(left: CreatorLine[], right: CreatorLine[]) {
  return left === right || (left.length === right.length &&
    left.every((line, index) => sameDraftLine(line, right[index])));
}

export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  try {
    const draft = JSON.parse(unpackText(raw)) as Draft;
    return Array.isArray(draft.lines) && isString(draft.text)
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

const openVersions = databaseOpener("lyssna-ttml-saves", db => {
  db.createObjectStore("versions", { keyPath: "id", autoIncrement: true }).createIndex("uri", "uri");
}, "TTML save history is unavailable");

async function readVersions<T>(query: (index: IDBIndex) => IDBRequest<T>) {
  const db = await openVersions();
  return requestResult(query(db.transaction("versions").objectStore("versions").index("uri")));
}

export async function listVersions(uri: string): Promise<DraftVersion[]> {
  const versions = await readVersions(index => index.getAll(uri));
  return versions.sort((a, b) => b.savedAt - a.savedAt);
}

async function removeVersions(ids: IDBValidKey[]) {
  if (!ids.length) return;
  const db = await openVersions();
  const transaction = db.transaction("versions", "readwrite");
  const store = transaction.objectStore("versions");
  for (const id of ids) store.delete(id);
  await transactionDone(transaction);
}

export async function addVersion(version: DraftVersion) {
  const db = await openVersions();
  const transaction = db.transaction("versions", "readwrite");
  const store = transaction.objectStore("versions");
  store.add(version);
  // Count after the insert in the same transaction. Only load full drafts
  // when pruning, since insertion order need not match the saved timestamps.
  const count = store.index("uri").count(version.uri);
  await transactionDone(transaction);
  if (count.result <= VERSION_LIMIT) return;
  const versions = await listVersions(version.uri);
  await removeVersions(versions.slice(VERSION_LIMIT).flatMap(({ id }) => id === undefined ? [] : [id]));
}

export async function deleteSaves(uri: string) {
  if (!writeDraft(uri, null)) throw new Error("Could not remove the saved draft.");
  const ids = await readVersions(index => index.getAllKeys(uri)).catch(() => []);
  await removeVersions(ids);
}
