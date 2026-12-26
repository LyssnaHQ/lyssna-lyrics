import { collapseWhitespace } from "../whitespace";
import { Spicetify } from "./compat";
import { normalizeText } from "./dom";
import { wrappedImage } from "../wrapped-data";
import {
  setCachedPlaylistFolders,
  type PlaylistFolderEntry,
  type PlaylistFolderPlaylistEntry,
} from "./config";

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function toFolderEntry(label: string, path: string): PlaylistFolderEntry {
  return { id: slugify(path), label, path, playlists: [] };
}

function readString(value: unknown) {
  return typeof value === "string" ? collapseWhitespace(value) : "";
}

const childKeys = ["items", "children", "rows", "entries"];

function collectChildren(node: Record<string, unknown>) {
  for (const key of childKeys) {
    const value = node[key];
    if (Array.isArray(value)) return value as unknown[];
  }
}

function extractName(node: Record<string, unknown>) {
  return (
    readString(node.name) ||
    readString(node.title) ||
    readString(node.label) ||
    readString(node.text)
  );
}

type MenuIndex = {
  names: Map<string, string | null>;
  covers: Map<string, string | undefined>;
};
let menuIndex: { expires: number; value: Promise<MenuIndex | undefined> } | undefined;
let lastMenuIndex: MenuIndex | undefined;

async function readMenuIndex(): Promise<MenuIndex> {
  const names = new Map<string, string | null>();
  const covers = new Map<string, string | undefined>();
  const root = Spicetify.Platform?.RootlistAPI;
  const data = await (root?.getContents?.() ?? root?.getRootContents?.());
  function visit(value: unknown) {
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    const uri = readString(node.uri);
    if (/^spotify:playlist:[A-Za-z0-9]+$/.test(uri)) {
      const label = extractName(node).toLowerCase();
      if (label) names.set(label, names.has(label) && names.get(label) !== uri ? null : uri);
      if (node.canAdd !== false && !covers.has(uri)) {
        const images = Array.isArray(node.images) ? node.images : [];
        const source = images.map(image => wrappedImage(image?.url ?? image)).find(Boolean);
        covers.set(uri, source);
      }
    }
    const children = collectChildren(node);
    if (children) for (const child of children) visit(child);
  }
  visit(data);
  return { names, covers };
}

function getMenuIndex() {
  if (menuIndex && menuIndex.expires > Date.now()) return menuIndex.value;
  const value = readMenuIndex().catch(() => undefined);
  menuIndex = { expires: Date.now() + 30_000, value };
  void value.then(index => {
    if (menuIndex?.value !== value) return;
    if (index) lastMenuIndex = index;
    if (!index?.covers.size) menuIndex.expires = Date.now() + 1000;
  });
  return value;
}

export async function lookupPlaylistUriByName(name: string) {
  const label = normalizeText(name);
  // Refresh stale library data without delaying the first frame of the menu.
  const pending = getMenuIndex();
  return lastMenuIndex?.names.get(label) ?? (await pending)?.names.get(label) ?? null;
}

export function playlistMenuCover(uri: string) {
  return lastMenuIndex?.covers.get(uri);
}

export async function playlistMenuEntries() {
  menuIndex = undefined;
  return (await getMenuIndex())?.covers;
}

function collectFolders(root: object) {
  const folders: PlaylistFolderEntry[] = [];

  function visit(value: unknown, path: string, parent?: PlaylistFolderEntry) {
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    const name = extractName(node);
    const type = readString(node.type);
    const uri = readString(node.uri);
    if (parent && name && (type.includes("playlist") || uri.includes(":playlist:"))) {
      parent.playlists.push({ name, uri: uri || null });
    }

    const children = collectChildren(node);
    let folder: PlaylistFolderEntry | undefined;
    if (name && name !== "<root>" && (children || type.includes("folder") || uri.includes(":folder:"))) {
      path = path ? path + " / " + name : name;
      folder = toFolderEntry(name, path);
      folders.push(folder);
    }
    if (children) for (const child of children) visit(child, path, folder);
  }

  visit(root, "");
  return folders;
}

const PLAYLIST_METADATA_CONCURRENCY = 8;

async function filterAddablePlaylists(folders: PlaylistFolderEntry[]) {
  const api = Spicetify.Platform?.PlaylistAPI;
  if (!api?.getMetadata) return;

  // Keep the first name for each URI, even if a nested folder finishes first.
  const entries = new Map<string, PlaylistFolderPlaylistEntry | null>();
  for (const folder of folders) {
    for (const playlist of folder.playlists) {
      if (playlist.uri && !entries.has(playlist.uri)) entries.set(playlist.uri, playlist);
    }
  }

  // One bounded queue for the whole library. Only update existing map values
  // while workers share its key iterator.
  const queue = entries.keys();
  async function worker() {
    for (const uri of queue) {
      try {
        const metadata = await api?.getMetadata?.(uri);
        if (metadata && (metadata.madeFor || metadata.canAdd === false || metadata.canEditItems === false ||
          readString(metadata.formatListData?.type).includes("daylist"))) {
          entries.set(uri, null);
        }
      } catch {
        // Keep the library entry if Spotify cannot provide metadata.
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(PLAYLIST_METADATA_CONCURRENCY, entries.size) }, worker));
  for (const { playlists } of folders) {
    let kept = 0;
    for (const candidate of playlists) {
      const entry = candidate.uri ? entries.get(candidate.uri) : candidate;
      if (entry) playlists[kept++] = entry;
    }
    playlists.length = kept;
  }
}

async function scanPlaylistFoldersFromApi(): Promise<PlaylistFolderEntry[] | null> {
  const rootlistApi = Spicetify.Platform?.RootlistAPI;
  if (!rootlistApi) return null;

  const candidateCalls = [
    () => rootlistApi.getContents?.(),
    () => rootlistApi.getRootContents?.(),
    () => rootlistApi.getContents?.({}),
  ];

  let receivedLibrary = false;
  for (const getData of candidateCalls) {
    try {
      const data = await getData();
      if (!data || typeof data !== "object" || !collectChildren(data as Record<string, unknown>)?.length) continue;

      const folders = collectFolders(data);
      if (folders.length) {
        await filterAddablePlaylists(folders);
        const unique = new Map<string, PlaylistFolderEntry>();
        for (const folder of folders) unique.set(folder.id, folder);
        return Array.from(unique.values());
      }
      receivedLibrary = true;
    } catch {
      continue;
    }
  }

  return receivedLibrary ? [] : null;
}

function getTextFromRow(row: HTMLElement) {
  const texts = Array.from(row.querySelectorAll<HTMLElement>("span, div, a, button"))
    .map((element) => collapseWhitespace(element.textContent))
    .filter(Boolean);

  return texts.find((text) => text.length > 1) ?? "";
}

function scanPlaylistFoldersFromSidebar(): PlaylistFolderEntry[] {
  const roots = Array.from(
    document.querySelectorAll<HTMLElement>(
      [
        '[aria-label*="Your Library" i]',
        '[data-testid*="library" i]',
        'nav[aria-label]',
        ".main-yourLibraryX-libraryRootlist",
        ".main-yourLibraryX-entryPoints",
      ].join(",")
    )
  );

  const uniqueFolders = new Map<string, PlaylistFolderEntry>();

  for (const root of roots) {
    const rows = Array.from(
      root.querySelectorAll<HTMLElement>(
        [
          '[role="treeitem"]',
          '[role="button"]',
          "button",
          "a",
          '[data-testid*="folder" i]',
          '[aria-expanded]',
        ].join(",")
      )
    );

    for (const row of rows) {
      const name =
        collapseWhitespace(row.getAttribute("aria-label")) ||
        collapseWhitespace(row.getAttribute("title")) ||
        getTextFromRow(row);

      if (!name) continue;

      const blob = collapseWhitespace(
        [
          row.getAttribute("aria-label"),
          row.getAttribute("data-testid"),
          row.className,
          row.outerHTML.slice(0, 300),
        ].join(" ")
      );

      const looksFolderish =
        blob.includes("folder") ||
        row.hasAttribute("aria-expanded") ||
        row.querySelector('[aria-label*="folder" i], [data-testid*="folder" i]') !== null;

      if (!looksFolderish) continue;

      const id = slugify(name);
      if (uniqueFolders.has(id)) continue;
      uniqueFolders.set(id, toFolderEntry(name, name));
    }
  }

  return Array.from(uniqueFolders.values());
}

let folderScan: Promise<PlaylistFolderEntry[] | null> | undefined;

function refreshFromLibrary() {
  if (folderScan) return folderScan;
  menuIndex = undefined;
  lastMenuIndex = undefined;
  folderScan = scanPlaylistFoldersFromApi().then(folders => {
    if (folders) setCachedPlaylistFolders(folders);
    return folders;
  }).finally(() => { folderScan = undefined; });
  return folderScan;
}

export async function refreshPlaylistFolderCache() {
  const apiFolders = await refreshFromLibrary();
  if (apiFolders?.length) return apiFolders;
  const folders = scanPlaylistFoldersFromSidebar();
  if (folders.length || !apiFolders) setCachedPlaylistFolders(folders);
  return folders;
}

export function startPlaylistFolderScans() {
  async function scan(retries = 2) {
    try {
      if (await refreshFromLibrary()) return;
    } catch (error) {
      console.warn("[Lyssna Lyrics] Could not refresh playlist folders", error);
    }
    if (retries > 0) window.setTimeout(() => void scan(retries - 1), 15_000);
  }
  void scan();
  window.setInterval(() => void scan(), 6 * 60 * 60 * 1000);
}
