import {
  SETTINGS_CHANGED_EVENT,
  getCachedPlaylistFolders,
  getSettings,
  type PlaylistFolderEntry,
} from "../config";
import { menuSelectors, getEncoreSubmenuTrigger, isElementVisible } from "../dom";
import { observeMenus } from "../observeMenus";
import { lookupPlaylistUriByName, playlistMenuEntries } from "../playlistFolders";
import { clearReadyCovers, readyPlaylistCover, warmPlaylistCover } from "../playlist-artwork";
import {
  addPlaylistImage,
  cleanupDetachedStates,
  customMenuStates,
  ensureCustomMenuState,
  releaseCustomMenuState,
} from "./playlistMenu/customMenu";
import {
  CUSTOM_ROOT_CLASS,
  getItemLabel,
  getMenuChildren,
  getMenuContentContainer,
  getMenuDepth,
  getMenuItemButton,
  isDivider,
  isSearchRow,
  normalizePlaylistMatchText,
} from "./playlistMenu/helpers";
import { getPlaylistUriFromRow } from "./playlistMenu/nativeMenu";

let stopObserving: (() => void) | undefined;
let hasAppliedCleanup = false;
let coverWarmup: AbortController | undefined;

async function preloadCovers(signal: AbortSignal) {
  // Spotify may initially return a partial library. Check again after startup,
  // including when only some of the playlist images were available.
  for (const delay of [0, 1500, 3500]) {
    if (delay) await new Promise(resolve => window.setTimeout(resolve, delay));
    if (signal.aborted) return;
    const covers = await playlistMenuEntries();
    if (!covers?.size) continue;
    const entries = covers.entries();
    async function worker() {
      for (const [uri, source] of entries) {
        if (signal.aborted) return;
        if (readyPlaylistCover(uri, source)) continue;
        await warmPlaylistCover(uri, source, signal).catch(() => {});
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, covers.size) }, worker));
    if (signal.aborted || (delay && [...covers].every(([uri, source]) => readyPlaylistCover(uri, source)))) return;
  }
}

function getSelectedFolders() {
  const settings = getSettings();
  if (!settings.overridePlaylistFolderBehavior) {
    return [];
  }

  const selectedIds = Array.isArray(settings.playlistOverrideFolderIds)
    ? settings.playlistOverrideFolderIds
    : [];
  if (selectedIds.length === 0) {
    return [];
  }

  const foldersById = new Map(
    getCachedPlaylistFolders().map((folder) => [folder.id, folder] as const)
  );

  return selectedIds
    .map((id) => foldersById.get(id) ?? null)
    .filter((folder): folder is PlaylistFolderEntry => folder !== null);
}

function isAddToPlaylistRootMenu(menu: HTMLElement) {
  if (getMenuDepth(menu) < 1) {
    return false;
  }

  const hostItem = getEncoreSubmenuTrigger(menu) ??
    menu.closest<HTMLElement>(".main-contextMenu-menuItem, [role='presentation']");
  if (!hostItem) return false;

  return normalizePlaylistMatchText(getItemLabel(hostItem)) === "add to playlist";
}

function isEncorePlaylistSubmenu(menu: HTMLElement) {
  let trigger = getEncoreSubmenuTrigger(menu);
  while (trigger) {
    if (normalizePlaylistMatchText(getItemLabel(trigger)) === "add to playlist") return true;
    const parent = trigger.closest<HTMLElement>(menuSelectors.encore);
    if (!parent || parent === menu) break;
    trigger = getEncoreSubmenuTrigger(parent);
  }
  return false;
}

function isTrackedRootMenu(menu: HTMLElement) {
  return (
    isAddToPlaylistRootMenu(menu) &&
    (isElementVisible(menu) ||
      menu.classList.contains(CUSTOM_ROOT_CLASS) ||
      Boolean(menu.dataset.spotifyPlusCustomFolders))
  );
}

function syncNativePlaylistCoverArt(rootMenus: HTMLElement[]) {
  if (!getSettings().showPlaylistMenuCoverArt) return;

  for (const menu of rootMenus) {
    if (menu.classList.contains(CUSTOM_ROOT_CLASS) && !menu.hasAttribute("data-lyssna-native-playlists")) continue;

    for (const row of getMenuChildren(getMenuContentContainer(menu))) {
      const button = getMenuItemButton(row);
      if (!button || isSearchRow(row) || isDivider(row)) continue;
      if (normalizePlaylistMatchText(getItemLabel(row)) === "new playlist") continue;
      if (button.getAttribute("aria-haspopup") === "menu") continue;

      const uri = getPlaylistUriFromRow(row);
      if (uri) addPlaylistImage(row, uri);
      else if (menu.matches(menuSelectors.encore)) {
        const label = getItemLabel(row);
        const pending = lookupPlaylistUriByName(label);
        void pending.then(found => {
          if (row.isConnected && getItemLabel(row) === label) addPlaylistImage(row, found);
        });
      }
    }
  }
}

function applyPlaylistMenuCleanup() {
  const folders = getSelectedFolders();
  const menus = Array.from(
    document.querySelectorAll<HTMLElement>(".main-contextMenu-menu, [role='menu']")
  );
  const rootMenus = menus.filter(isTrackedRootMenu);

  const playlistMenus = menus.filter(menu =>
    rootMenus.includes(menu) || (isElementVisible(menu) && isEncorePlaylistSubmenu(menu)));
  for (const menu of playlistMenus) {
    if (menu.matches(menuSelectors.encore)) menu.setAttribute("data-lyssna-playlist-menu", "");
  }
  syncNativePlaylistCoverArt(playlistMenus);

  if (folders.length === 0 || rootMenus.length === 0) {
    if (hasAppliedCleanup || customMenuStates.size > 0) {
      resetPlaylistMenuCleanup();
    }
    return;
  }

  cleanupDetachedStates(rootMenus);

  for (const menu of rootMenus) {
    if (menu.matches(menuSelectors.encore) && !folders.some(folder => folder.playlists.length)) {
      releaseCustomMenuState(menu);
      continue;
    }
    ensureCustomMenuState(menu, folders);
  }

  hasAppliedCleanup = true;
}

function resetPlaylistMenuCleanup() {
  for (const rootMenu of Array.from(customMenuStates.keys())) {
    releaseCustomMenuState(rootMenu);
  }

  hasAppliedCleanup = false;
}

function refreshPlaylistMenuController() {
  const settings = getSettings();
  if (settings.showPlaylistMenuCoverArt && !coverWarmup) {
    coverWarmup = new AbortController();
    void preloadCovers(coverWarmup.signal);
  } else if (!settings.showPlaylistMenuCoverArt) {
    coverWarmup?.abort();
    clearReadyCovers();
    coverWarmup = undefined;
  }
  const active =
    settings.showPlaylistMenuCoverArt ||
    (settings.overridePlaylistFolderBehavior &&
      Array.isArray(settings.playlistOverrideFolderIds) &&
      settings.playlistOverrideFolderIds.length > 0);

  if (active) {
    applyPlaylistMenuCleanup();
    if (stopObserving) return;

    stopObserving = observeMenus(applyPlaylistMenuCleanup);
    return;
  }

  stopObserving?.();
  stopObserving = undefined;
  document.querySelectorAll("[data-lyssna-playlist-menu]").forEach(menu => {
    menu.removeAttribute("data-lyssna-playlist-menu");
  });

  if (hasAppliedCleanup || customMenuStates.size > 0) {
    resetPlaylistMenuCleanup();
  }
}

function onSettingsChanged(event: Event) {
  const key = (event as CustomEvent<{ key?: string }>).detail?.key;
  if (
    key !== "overridePlaylistFolderBehavior" &&
    key !== "playlistOverrideFolderIds" &&
    key !== "showPlaylistMenuCoverArt"
  ) {
    return;
  }

  if (key === "showPlaylistMenuCoverArt") {
    resetPlaylistMenuCleanup();
    if (!getSettings().showPlaylistMenuCoverArt) {
      document
        .querySelectorAll<HTMLElement>(".spotify-plus-playlist-menu-image-slot")
        .forEach((slot) => slot.remove());
    }
  }

  refreshPlaylistMenuController();
}

export function startPlaylistMenuController() {
  refreshPlaylistMenuController();
  window.addEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);
}
