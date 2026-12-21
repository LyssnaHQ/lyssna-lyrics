import { Spicetify } from "./compat";
import { normalizeText } from "./dom";
import { wrappedImage } from "../wrapped-data";
import {
  setCachedPlaylistFolders,
  type PlaylistFolderEntry,
  type PlaylistFolderPlaylistEntry,
} from "./config";

function normalizeLabel(value: string | null | undefined) {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function toFolderEntry(
  label: string,
  path: string,
  playlists: PlaylistFolderPlaylistEntry[] = []
): PlaylistFolderEntry {
  return {
    id: slugify(path || label),
    label,
    path: path || label,
    playlists,
  };
}

function readString(value: unknown) {
  return typeof value === "string" ? normalizeLabel(value) : "";
}

function looksLikeFolder(node: Record<string, unknown>) {
  const type = readString(node.type);
  const uri = readString(node.uri);
  const hasChildren =
    Array.isArray(node.items) ||
    Array.isArray(node.children) ||
    Array.isArray(node.rows) ||
    Array.isArray(node.entries);

  return type.includes("folder") || uri.includes(":folder:") || hasChildren;
}

function collectChildren(node: Record<string, unknown>) {
  const keys = ["items", "children", "rows", "entries"];

  for (const key of keys) {
    const value = node[key];
    if (Array.isArray(value)) return value as unknown[];
  }

  return [];
}

function extractName(node: Record<string, unknown>) {
  return (
    readString(node.name) ||
    readString(node.title) ||
    readString(node.label) ||
    readString(node.text)
  );
}

type PlaylistCandidate = {
  name: string;
  uri: string;
};

const PLAYLIST_METADATA_CONCURRENCY = 8;
const playlistMetadataCache = new Map<string, Promise<PlaylistFolderPlaylistEntry | null>>();

function collectDirectPlaylistCandidates(
  node: Record<string, unknown>,
  target: PlaylistCandidate[] = []
) {
  const children = collectChildren(node);

  for (const child of children) {
    if (!child || typeof child !== "object") continue;
    const entry = child as Record<string, unknown>;
    const type = readString(entry.type);
    const uri = readString(entry.uri);
    const name = extractName(entry);

    if (
      name &&
      (type.includes("playlist") || uri.includes("spotify:playlist:") || uri.includes(":playlist:"))
    ) {
      target.push({ name, uri });
    }
  }

  return target;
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
      const label = normalizeText(extractName(node));
      if (label) names.set(label, names.has(label) && names.get(label) !== uri ? null : uri);
      if (node.canAdd !== false && !covers.has(uri)) {
        const images = Array.isArray(node.images) ? node.images : [];
        const source = images.map(image => wrappedImage(image?.url ?? image)).find(Boolean);
        covers.set(uri, source);
      }
    }
    for (const child of collectChildren(node)) visit(child);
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

async function filterAddablePlaylists(candidates: PlaylistCandidate[]) {
  const playlistApi = Spicetify.Platform?.PlaylistAPI;
  const results: Array<PlaylistFolderPlaylistEntry | null> = Array.from(
    { length: candidates.length },
    () => null
  );
  let nextIndex = 0;

  const resolveCandidate = async (candidate: PlaylistCandidate) => {
    if (!candidate.uri || !playlistApi?.getMetadata) {
      return { name: candidate.name, uri: candidate.uri || null };
    }

    const cached = playlistMetadataCache.get(candidate.uri);
    if (cached) {
      return cached;
    }

    const pending = (async () => {
      try {
        const metadata = await playlistApi.getMetadata?.(candidate.uri);
        if (!metadata) {
          return { name: candidate.name, uri: candidate.uri };
        }

        if (metadata.madeFor) {
          return null;
        }

        if (metadata.canAdd === false || metadata.canEditItems === false) {
          return null;
        }

        const formatType = readString(metadata.formatListData?.type);
        if (formatType.includes("daylist")) {
          return null;
        }

        return { name: candidate.name, uri: candidate.uri };
      } catch {
        return { name: candidate.name, uri: candidate.uri };
      }
    })();

    playlistMetadataCache.set(candidate.uri, pending);
    return pending;
  };

  const workers = Array.from(
    { length: Math.min(PLAYLIST_METADATA_CONCURRENCY, candidates.length) },
    async () => {
      while (nextIndex < candidates.length) {
        const currentIndex = nextIndex;
        nextIndex += 1;
        results[currentIndex] = await resolveCandidate(candidates[currentIndex]);
      }
    }
  );

  await Promise.all(workers);
  return results.filter((playlist): playlist is PlaylistFolderPlaylistEntry => playlist !== null);
}

async function traverseFolderNodes(
  node: unknown,
  folders: Map<string, PlaylistFolderEntry>,
  path: string[] = []
) {
  if (!node || typeof node !== "object") return;

  const entry = node as Record<string, unknown>;
  const name = extractName(entry);
  const children = collectChildren(entry);
  const isRealNamedFolder = Boolean(name) && name !== "<root>";
  const nextPath = isRealNamedFolder ? [...path, name] : path;

  if (isRealNamedFolder && looksLikeFolder(entry)) {
    const folderPath = nextPath.join(" / ");
    const directPlaylists = await filterAddablePlaylists(
      collectDirectPlaylistCandidates(entry)
    );
    folders.set(
      slugify(folderPath),
      toFolderEntry(name, folderPath, directPlaylists)
    );
  }

  for (const child of children) {
    await traverseFolderNodes(child, folders, nextPath);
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
      if (!data || typeof data !== "object" || !collectChildren(data as Record<string, unknown>).length) continue;

      const folders = new Map<string, PlaylistFolderEntry>();
      await traverseFolderNodes(data, folders);
      if (folders.size) return Array.from(folders.values());
      receivedLibrary = true;
    } catch {
      continue;
    }
  }

  return receivedLibrary ? [] : null;
}

function getTextFromRow(row: HTMLElement) {
  const texts = Array.from(row.querySelectorAll<HTMLElement>("span, div, a, button"))
    .map((element) => normalizeLabel(element.textContent))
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
        normalizeLabel(row.getAttribute("aria-label")) ||
        normalizeLabel(row.getAttribute("title")) ||
        getTextFromRow(row);

      if (!name) continue;

      const blob = normalizeLabel(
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
  playlistMetadataCache.clear();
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
