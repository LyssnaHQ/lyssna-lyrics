import { ignoreFailure } from "../ignore-failure";
import { readLocal } from "../local-storage";
import { listen } from "../listen";
import { useEffect, useState, useSyncExternalStore } from "react";
import { marketplaceIndex } from "../marketplace-index";
import { Spicetify, storage } from "./compat";

export const SETTINGS_CHANGED_EVENT = "lyssna-rewrite:enhancements-changed";
const storageKey = "lyssna-lyrics.rewrite-enhancements.v1";
const folderKey = "lyssna-lyrics.rewrite-playlist-folders.v1";

export const performanceDefaults = {
  performanceIdleLayers: true,
  performanceHeaderBlur: true,
  performanceHomePlayButton: true,
  performanceCssPatches: true,
  performancePauseCoverArt: false,
  performancePauseOffscreen: false,
  lyssnaPerformanceFixes: true,
  deferMarketplaceCatalog: true,
};
export type PerformanceKey = keyof typeof performanceDefaults;

const defaults = {
  enhanceSpotifyPerformance: true,
  ...performanceDefaults,
  hideYourUpdatesSection: true,
  hideHomeConfigMenuItem: true,
  hideAccountMenuItem: false,
  hideProfileMenuItem: false,
  hideRecentsMenuItem: true,
  hideSupportMenuItem: true,
  hidePrivateSessionMenuItem: false,
  hideLogOutMenuItem: false,
  hideFriendActivityButton: true,
  hideLyricsButton: true,
  hideMiniplayerButton: true,
  starryNightBottomBar: false,
  disablePeek: true,
  djPrompting: true,
  restoreOldDevicePicker: true,
  restoreOldShareMenu: true,
  showTrackCopyMenu: true,
  randomPlaylistSort: true,
  dragPlaylistColumns: false,
  overridePlaylistFolderBehavior: false,
  showPlaylistMenuCoverArt: false,
  playlistOverrideFolderIds: [] as string[],
  playlistBaseFolderId: "",
};

type EnhancementSettings = typeof defaults;
export type EnhancementKey = keyof EnhancementSettings;

export function useStarryNightInstalled() {
  const [installed, setInstalled] = useState(false);
  const active = !!document.querySelector(".starrynight-playbar, .starrynight-top-container");
  useEffect(() => {
    if (active) return;
    let live = true;
    const key = "marketplace:installed-themes";
    void marketplaceIndex(window, key).catch(ignoreFailure).then(value => {
      if (!live) return;
      try {
        const list = JSON.parse(typeof value === "string" ? value : readLocal(key) ?? "[]");
        setInstalled(Array.isArray(list) && list.some(item =>
          typeof item === "string" && /\/StarryNight\/user\.css$/i.test(item)));
      } catch { setInstalled(false); }
    });
    return () => { live = false; };
  }, [active]);
  return active || installed;
}

export interface PlaylistFolderPlaylistEntry { name: string; uri: string | null }
export interface PlaylistFolderEntry { id: string; label: string; path: string; playlists: PlaylistFolderPlaylistEntry[] }

export function configuredExtensions() {
  const extensions = Spicetify.Config?.extensions;
  return (Array.isArray(extensions) ? extensions : typeof extensions === "string" ? extensions.split("|") : [])
    .filter((name): name is string => typeof name === "string");
}

export function hasStandaloneSpotifyPlus() {
  return configuredExtensions().some((name) => /(?:^|[/\\])spotify-plus\.(?:js|mjs)$/i.test(name.trim()));
}

export function hasStandalonePerformanceAdviser() {
  return !!(window as Window & { __perfAdviser?: unknown }).__perfAdviser ||
    !!document.getElementById("perf-adviser-fixes") ||
    configuredExtensions().some((name) => /(?:^|[/\\])perf-adviser\.(?:js|mjs)(?:[?#]|$)/i.test(name.trim()));
}

const legacyFile = /(?:^|[/\\])lyssna-lyrics-legacy\.(?:js|mjs)(?:[?#]|$)/i;

export function hasLegacyLoader() {
  return configuredExtensions().some((name) => legacyFile.test(name.trim())) ||
    Array.from(document.scripts).some((script) => legacyFile.test(script.src));
}

function parse(value: string | null) {
  try { return JSON.parse(value ?? "null"); } catch { return null; }
}

export function enhancementPreferences(saved: Record<string, unknown>) {
  const patch: Partial<EnhancementSettings> = {};
  for (const key of Object.keys(defaults) as EnhancementKey[]) {
    const setting = saved[key];
    const fallback = defaults[key];
    if (Array.isArray(fallback) ? Array.isArray(setting) && setting.every((item) => typeof item === "string") : typeof setting === typeof fallback) {
      (patch as Record<string, unknown>)[key] = setting;
    }
  }
  if (!patch.playlistOverrideFolderIds && patch.playlistBaseFolderId) patch.playlistOverrideFolderIds = [patch.playlistBaseFolderId];
  return patch;
}

function readSpotifyPlusPreferences(read: (key: string) => Record<string, unknown> | undefined) {
  return enhancementPreferences(Object.fromEntries(Object.keys(defaults).map((key) => [key, read(`spotify-plus-settings.${key}`)?.value])));
}

export function initializeEnhancementPreferences(read: (key: string) => Record<string, unknown> | undefined) {
  if (storage.get(storageKey) != null) return;
  const existing = parse(storage.get("LL:enhancements")) ?? {};
  const spotifyPlus = hasStandaloneSpotifyPlus() ? readSpotifyPlusPreferences(read) : {};
  storage.set(storageKey, JSON.stringify({ ...enhancementPreferences(existing), ...spotifyPlus }));
}

export function resetEnhancementPreferences(clearData: boolean) {
  // An empty record uses the built-in defaults and skips importing Legacy preferences.
  storage.set(storageKey, "{}");
  if (clearData) setCachedPlaylistFolders([]);
}

let lastSaved: string | null | undefined;
let snapshot = defaults;
export function getSettings(): EnhancementSettings {
  const value = storage.get(storageKey);
  if (value === lastSaved) return snapshot;
  lastSaved = value;
  snapshot = { ...defaults, ...enhancementPreferences(parse(value) ?? {}) };
  return snapshot;
}

export function getSetting<Key extends EnhancementKey>(key: Key) {
  return getSettings()[key];
}

export function setSetting<Key extends EnhancementKey>(key: Key, value: EnhancementSettings[Key]) {
  saveEnhancementPreferences({ [key]: value });
}

export function saveEnhancementPreferences(patch: Partial<EnhancementSettings>) {
  const current = getSettings();
  const changed = (Object.keys(patch) as EnhancementKey[]).filter((key) => JSON.stringify(patch[key]) !== JSON.stringify(current[key]));
  if (!changed.length) return;
  const next = JSON.stringify({ ...current, ...patch });
  storage.set(storageKey, next);
  if (storage.get(storageKey) !== next) throw new Error("Enhancement preferences could not be saved.");
  for (const key of changed) window.dispatchEvent(new CustomEvent(SETTINGS_CHANGED_EVENT, { detail: { key } }));
}

export function applySpotifyTweaksPreset(useDefaults: boolean) {
  const toggles = Object.entries(defaults).filter(([key, value]) => typeof value === "boolean" && !Object.hasOwn(performanceDefaults, key));
  saveEnhancementPreferences({
    ...Object.fromEntries(toggles.map(([key, value]) => [key, useDefaults && value])),
    enhanceSpotifyPerformance: true,
  });
}

export function subscribeSettings(update: () => void) {
  return listen(window, SETTINGS_CHANGED_EVENT, update);
}

export function lyssnaPerformanceEnabled() {
  const settings = getSettings();
  return settings.enhanceSpotifyPerformance && settings.lyssnaPerformanceFixes;
}

export function useEnhancedPerformance() {
  return useSyncExternalStore(subscribeSettings, lyssnaPerformanceEnabled);
}

type FolderSnapshot = {
  value: string | null;
  folders: PlaylistFolderEntry[];
  byId: Map<string, PlaylistFolderEntry>;
};

// A menu can trigger many mutations. Share its parsed library until the
// storage value changes and let GC reclaim it between menu openings.
let cachedFolders: WeakRef<FolderSnapshot> | undefined;

function readFolderPlaylists(items: unknown) {
  const playlists: PlaylistFolderPlaylistEntry[] = [];
  if (!Array.isArray(items)) return playlists;
  for (const item of items) {
    if (typeof item === "string") playlists.push({ name: item, uri: null });
    else if (typeof item?.name === "string") {
      playlists.push({ name: item.name, uri: typeof item.uri === "string" ? item.uri : null });
    }
  }
  return playlists;
}

function folderSnapshot(): FolderSnapshot {
  const value = storage.get(folderKey);
  const cached = cachedFolders?.deref();
  if (cached && cached.value === value) return cached;

  const folders: PlaylistFolderEntry[] = [];
  const byId = new Map<string, PlaylistFolderEntry>();
  const saved = parse(value);
  if (Array.isArray(saved)) {
    for (const folder of saved) {
      if (typeof folder?.id !== "string" || typeof folder.label !== "string" || typeof folder.path !== "string") continue;
      const entry = {
        id: folder.id, label: folder.label, path: folder.path,
        playlists: readFolderPlaylists(folder.playlists),
      };
      folders.push(entry);
      byId.set(entry.id, entry);
    }
  }
  const snapshot = { value, folders, byId };
  cachedFolders = new WeakRef(snapshot);
  return snapshot;
}

export function getCachedPlaylistFolders() {
  return folderSnapshot().folders;
}

export function getSelectedPlaylistFolders() {
  const { overridePlaylistFolderBehavior, playlistOverrideFolderIds } = getSettings();
  const selected: PlaylistFolderEntry[] = [];
  if (overridePlaylistFolderBehavior && playlistOverrideFolderIds.length) {
    const { byId } = folderSnapshot();
    for (const id of playlistOverrideFolderIds) {
      const folder = byId.get(id);
      if (folder) selected.push(folder);
    }
  }
  return selected;
}

export function setCachedPlaylistFolders(folders: PlaylistFolderEntry[]) {
  storage.set(folderKey, JSON.stringify(folders));
  window.dispatchEvent(new CustomEvent(SETTINGS_CHANGED_EVENT, { detail: { key: "playlistOverrideFolderIds" } }));
}
