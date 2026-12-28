import { logDiagnostic } from "./diagnostics";
import { spicetify, spotikit } from "./host";
import { cataloguePlaylist, playlistContentsChanged } from "./spotify-song";

type Row = { uri: string; uid: string };
type LibraryItem = {
  uri: string; name: string; items?: LibraryItem[]; isOwnedBySelf?: boolean;
  owner?: { username?: string }; canAdd?: boolean; canRemove?: boolean;
};
type PlaylistPlatform = {
  RootlistAPI: {
    getContents?(): Promise<LibraryItem>;
    getRootContents?(): Promise<LibraryItem>;
    createPlaylist(name: string, position: { before: "start" }): Promise<string | null>;
  };
  PlaylistAPI: {
    getContents(uri: string, options: { offset: number; limit: number }): Promise<{ items: Row[]; totalLength: number }>;
    add(uri: string, tracks: string[], position: { before: "start" } | { after: "end" }, options: { silent: boolean }): Promise<void>;
    remove(uri: string, rows: Row[]): Promise<void>;
    uploadImage(file: File): Promise<string>;
    getMetadata(uri: string): Promise<LibraryItem>;
    updateDetails(uri: string, details: { imageUploadToken: string } | { name: string }): Promise<void>;
  };
};

export const playlistPlatform = () => (spotikit()?.Platform ?? spicetify()?.Platform) as unknown as PlaylistPlatform | undefined;
export const owned = (item: LibraryItem, spotify: string) => item.isOwnedBySelf ?? item.owner?.username === spotify;

export const normalizeName = (text: string) => text.trim().replaceAll("\u2019", "'").toLowerCase();
export async function ownedPlaylists(spotify: string, names: string[], startup = false) {
  const root = playlistPlatform()?.RootlistAPI;
  const library = await (root?.getContents?.() ?? root?.getRootContents?.());
  if (!Array.isArray(library?.items)) throw new Error("Couldn't check your Spotify library. Try again or paste a playlist link.");
  if (startup && !library.items.length) throw new Error("Spotify library is empty or still loading.");
  // A settings panel looks up one name. Startup can request all four.
  // Only matching URIs need to survive traversal of the library.
  const targets = names.map(normalizeName);
  const matches = targets.map(() => new Set<string>());
  function visit(item: LibraryItem) {
    if (cataloguePlaylist.test(item.uri) && owned(item, spotify) && item.name) {
      const index = targets.indexOf(normalizeName(item.name));
      if (index >= 0) matches[index].add(item.uri);
    }
    item.items?.forEach(visit);
  }
  library.items.forEach(visit);
  return targets.map(name => [...matches[targets.indexOf(name)]]);
}

type PlaylistAPI = PlaylistPlatform["PlaylistAPI"];

async function visitPlaylist(api: PlaylistAPI, uri: string, visit: (row: Row) => void) {
  let offset = 0;
  for (;;) {
    const page = await api.getContents(uri, { offset, limit: 200 });
    if (!Number.isInteger(page.totalLength) || !page.items || (!page.items.length && offset < page.totalLength))
      throw new Error("Spotify couldn't read the entire playlist. Try refreshing again.");
    for (const row of page.items) {
      if (!row?.uri) throw new Error("Spotify returned incomplete playlist items. Refresh again.");
      visit(row);
    }
    offset += page.items.length;
    if (offset >= page.totalLength) return;
  }
}

type Selection = {
  linked: boolean;
  managed: Set<string>;
  wanted: Set<string>;
  tracks: string[];
  kind: string;
  includeMinor: boolean;
  excluded: number;
  missing: number;
};

export async function syncPlaylistRows(api: PlaylistAPI, uri: string, guard: () => void,
  { linked, managed, wanted, tracks, kind, includeMinor, excluded, missing }: Selection) {
  const existing: Row[] = [];
  const obsolete: Row[] = [];
  if (linked) {
    let missingId = false;
    await visitPlaylist(api, uri, row => {
      if (wanted.has(row.uri)) existing.push(row);
      else if (managed.has(row.uri)) obsolete.push(row);
      else return;
      if (!row.uid) missingId = true;
    });
    if (missingId)
      throw new Error("Spotify didn't provide playlist row IDs. Refresh again.");
  }
  // Preserve the longer matching end. Ties append. Ignore obsolete rows
  // when comparing so removing them need not disturb neighboring tracks.
  let prefix = 0, suffix = 0;
  const limit = Math.min(tracks.length, existing.length);
  while (prefix < limit && existing[prefix].uri === tracks[prefix]) prefix++;
  if (prefix < limit) {
    while (suffix < limit && existing[existing.length - 1 - suffix].uri === tracks[tracks.length - 1 - suffix]) suffix++;
  }
  const prepend = suffix > prefix;
  const add = prepend ? tracks.slice(0, -suffix) : tracks.slice(prefix);
  const remove = prepend ? existing.slice(0, -suffix) : existing.slice(prefix);
  for (const row of obsolete) remove.push(row);
  const changed = add.length || remove.length;
  logDiagnostic?.("lyrics", "playlist-sync", { kind, includeMinor, eligible: tracks.length,
    excluded, missing, obsolete: obsolete.length, adding: add.length, removing: remove.length });

  // Verify the managed sequence a page at a time. Before deleting anything,
  // ignore precisely the old row IDs that are about to be removed.
  async function confirmed(stale?: Set<string>) {
    let index = 0, matches = true;
    await visitPlaylist(api, uri, row => {
      if (managed.has(row.uri) && !stale?.has(row.uid) && row.uri !== tracks[index++]) matches = false;
    });
    return matches && index === tracks.length;
  }

  try {
    // Add first, then remove only the old row IDs. Unrelated manual additions stay intact.
    for (let i = 0; i < add.length; i += 100) {
      guard();
      const batch = prepend ? add.slice(Math.max(0, add.length - i - 100), add.length - i) : add.slice(i, i + 100);
      await api.add(uri, batch, prepend ? { before: "start" } : { after: "end" }, { silent: true });
    }
    if (remove.length && add.length) {
      const stale = new Set(remove.map(row => row.uid));
      if (!await confirmed(stale))
        throw new Error("Spotify hasn't confirmed the new tracks. Old tracks kept. Refresh to retry.");
    }
    for (let i = 0; i < remove.length; i += 100) {
      guard();
      await api.remove(uri, remove.slice(i, i + 100));
    }
    guard();
    if (changed && !await confirmed())
      throw new Error("Spotify hasn't confirmed the new order. Refresh again to finish syncing.");
  } finally {
    // Spotify may have applied some batches even when the readback fails.
    if (changed) window.dispatchEvent(new CustomEvent(playlistContentsChanged, { detail: uri }));
  }
}
