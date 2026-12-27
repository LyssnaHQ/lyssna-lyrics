import { isBoolean, isString } from "../../../value-types";
import { collapseWhitespace } from "../../../whitespace";
import { Spicetify } from "../../compat";
import { menuActionLabel, menuSelectors, getEncoreSubmenu, normalizeText, openEncoreSubmenu } from "../../dom";
import {
  ACTION_MATCH_MAX_ATTEMPTS,
  ACTION_MATCH_RETRY_DELAY_MS,
  FOLDER_OPEN_MAX_ATTEMPTS,
  FOLDER_OPEN_RETRY_DELAY_MS,
  getMenuChildren,
  getMenuContentContainer,
  getMenuItemButton,
  menuRows,
  menuButton,
  isBlockedPlaylistName,
  isConnectedElement,
  isDivider,
  isSearchRow,
  normalizePlaylistMatchText,
  wait,
  type NativePlaylistEntry,
  type RootFolderSource,
} from "./helpers";

const playlistMetadataEligibilityCache = new Map<string, boolean | Promise<boolean>>();
const playlistContentsUriCache = new Map<string, Promise<Set<string>>>();

function isTrackUri(value: unknown): value is string {
  return isString(value) && /^spotify:track:[A-Za-z0-9]+$/.test(value);
}

function findInMenu<T>(root: HTMLElement, inspect: (element: HTMLElement) => T | null) {
  const direct = inspect(root);
  if (direct !== null) return direct;
  for (const child of root.querySelectorAll<HTMLElement>("*")) {
    const match = inspect(child);
    if (match !== null) return match;
  }
  return null;
}

function onlyTracks(items: unknown[]): items is string[] {
  for (const item of items) if (!isTrackUri(item)) return false;
  return true;
}

const trackListKeys = ["uris", "selectedUris", "tracks", "trackUris"];

export function getSelectedTrackUrisFromContextMenu(rootMenu: HTMLElement) {
  const host = rootMenu.closest<HTMLElement>("#context-menu");
  if (!host) return [];

  // The shortest nonempty candidate wins, with discovery order breaking
  // ties. Nothing later in the React tree can improve a single track.
  const seen = new Set<object>();
  let best: string[] = [];
  function consider(uris: string[]) {
    const unique = new Set(uris);
    if (!best.length || unique.size < best.length) best = [...unique];
    return best.length === 1;
  }

  function visit(value: unknown): boolean {
    if (!value || typeof value !== "object" || seen.has(value)) return false;
    seen.add(value);
    if (Array.isArray(value)) {
      if (value.length && onlyTracks(value)) return consider(value);
      for (const item of value) if (visit(item)) return true;
      return false;
    }

    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const nested = record[key];
      if (isTrackUri(nested)) {
        best = [nested];
        return true;
      }
      if (!nested || typeof nested !== "object") continue;
      if (Array.isArray(nested) && trackListKeys.includes(key)) {
        const direct = nested.filter(isTrackUri);
        if (direct.length) {
          if (consider(direct)) return true;
          continue;
        }
      }
      if (visit(nested)) return true;
    }
    return false;
  }

  return findInMenu(host, element => {
    for (const key of Object.keys(element)) {
      if (!key.startsWith("__reactProps") && !key.startsWith("__reactFiber")) continue;
      if (visit((element as unknown as Record<string, unknown>)[key])) return best;
    }
    return null;
  }) ?? best;
}

export function closeContextMenu(rootMenu: HTMLElement) {
  const hostMenu = rootMenu.closest<HTMLElement>("#context-menu");
  const tippyRoot = rootMenu.closest<HTMLElement>("[data-tippy-root]");

  (document.activeElement as HTMLElement | null)?.blur?.();
  if (hostMenu) {
    hostMenu.style.display = "none";
  }
  if (tippyRoot) {
    tippyRoot.style.display = "none";
    window.setTimeout(() => {
      tippyRoot.remove();
    }, 0);
  }
}

export async function getPlaylistTrackUriSet(playlistUri: string) {
  const cached = playlistContentsUriCache.get(playlistUri);
  if (cached) {
    return cached;
  }

  const pending = (async () => {
    try {
      const items =
        (await Spicetify.Platform?.PlaylistAPI?.getContents?.(playlistUri, {
          limit: 100000,
        }))?.items ?? [];

      const uris = new Set<string>();
      for (const item of items) {
        const uri =
          isString(item?.uri)
            ? item.uri
            : isString(item?.link)
              ? item.link
              : null;
        if (isTrackUri(uri)) {
          uris.add(uri);
        }
      }

      return uris;
    } catch {
      return new Set<string>();
    }
  })();

  playlistContentsUriCache.set(playlistUri, pending);
  return pending;
}

function playlistUriInText(text: string | null) {
  return text?.match(/spotify:playlist:[A-Za-z0-9]+/)?.[0] ?? null;
}

function findPlaylistUriInValue(value: unknown, seen: Set<object>): string | null {
  if (isString(value)) return playlistUriInText(value);
  if (!value || typeof value !== "object" || seen.has(value)) return null;
  seen.add(value);
  const values = Array.isArray(value) ? value : Object.values(value);
  for (const nested of values) {
    const uri = findPlaylistUriInValue(nested, seen);
    if (uri) return uri;
  }
  return null;
}

export function getPlaylistUriFromRow(row: HTMLElement | null | undefined): string | null {
  if (!row || typeof row.querySelectorAll !== "function") return null;

  let seen: Set<object> | undefined;
  return findInMenu(row, element => {
    for (const name of element.getAttributeNames()) {
      const uri = playlistUriInText(element.getAttribute(name));
      if (uri) return uri;
    }
    for (const value of Object.values(element.dataset)) {
      const uri = playlistUriInText(value ?? null);
      if (uri) return uri;
    }
    for (const key of Object.keys(element)) {
      if (!key.startsWith("__reactProps")) continue;
      const props = (element as unknown as Record<string, unknown>)[key];
      const uri = findPlaylistUriInValue(props, seen ??= new Set());
      if (uri) return uri;
    }
    return null;
  });
}

async function readPlaylistEligibility(uri: string) {
  try {
    const metadata = await Spicetify.Platform?.PlaylistAPI?.getMetadata?.(uri);
    return !metadata || (!metadata.madeFor && metadata.canAdd !== false && metadata.canEditItems !== false &&
      !normalizeText(metadata.formatListData?.type).includes("daylist"));
  } catch {
    return true;
  }
}

function playlistEligibility(uri: string) {
  const cached = playlistMetadataEligibilityCache.get(uri);
  if (cached !== undefined) return cached;

  const pending = readPlaylistEligibility(uri).then(allowed => {
    playlistMetadataEligibilityCache.set(uri, allowed);
    return allowed;
  });
  playlistMetadataEligibilityCache.set(uri, pending);
  return pending;
}

export function getNestedPopup(parentItem: HTMLElement | null | undefined) {
  if (!parentItem || typeof parentItem.querySelectorAll !== "function") {
    return null;
  }

  if (parentItem.matches(menuSelectors.row)) {
    const popupMenu = getEncoreSubmenu(parentItem);
    const popupRoot = popupMenu?.closest<HTMLElement>("[data-trigger='ContextMenuSubmenu'], [data-encore-id='popover']");
    return popupMenu && popupRoot ? { popupMenu, popupRoot } : null;
  }

  const popupMenu = Array.from(
    parentItem.querySelectorAll<HTMLElement>(".main-contextMenu-menu, [role='menu']")
  ).find((menu) => Number(menu.getAttribute("data-depth") ?? "0") >= 2);
  const popupRoot = popupMenu?.closest<HTMLElement>("[data-tippy-root]");

  if (!popupMenu || !popupRoot) {
    return null;
  }

  return { popupMenu, popupRoot };
}

function dispatchFolderOpenEvents(parentItem: HTMLElement, button: HTMLElement, attempt: number) {
  const hoverEvents = [
    new MouseEvent("mouseenter", { bubbles: true }),
    new MouseEvent("mouseover", { bubbles: true }),
    new MouseEvent("mousemove", { bubbles: true }),
    new PointerEvent("pointerenter", { bubbles: true }),
    new PointerEvent("pointerover", { bubbles: true }),
    new PointerEvent("pointermove", { bubbles: true }),
  ];

  for (const event of hoverEvents) {
    button.dispatchEvent(event);
    parentItem.dispatchEvent(event);
  }

  button.focus();

  if (attempt < 1) {
    return;
  }

  const clickEvents = [
    new PointerEvent("pointerdown", { bubbles: true }),
    new MouseEvent("mousedown", { bubbles: true }),
    new PointerEvent("pointerup", { bubbles: true }),
    new MouseEvent("mouseup", { bubbles: true }),
    new MouseEvent("click", { bubbles: true }),
  ];

  for (const event of clickEvents) {
    button.dispatchEvent(event);
  }
}

export async function ensureNestedPopupReady(parentItem: HTMLElement, button: HTMLElement) {
  const existingPopup = getNestedPopup(parentItem);
  if (existingPopup) {
    return existingPopup;
  }

  const encore = button.matches(menuSelectors.row);
  for (let attempt = 0; attempt <= FOLDER_OPEN_MAX_ATTEMPTS; attempt += 1) {
    if (!isConnectedElement(parentItem) || !isConnectedElement(button)) {
      return null;
    }

    if (encore) {
      if (attempt === 0) openEncoreSubmenu(button);
    } else {
      dispatchFolderOpenEvents(parentItem, button, attempt);
    }

    const popup = getNestedPopup(parentItem);
    if (popup) {
      return popup;
    }

    await wait(FOLDER_OPEN_RETRY_DELAY_MS);
  }

  return getNestedPopup(parentItem);
}

export async function findNativeActionMatchWithRetry(
  scope: ParentNode | null | undefined,
  playlistUri: string | null,
  normalizedActionLabel: string
) {
  for (let attempt = 0; attempt <= ACTION_MATCH_MAX_ATTEMPTS; attempt += 1) {
    const match = findMenuAction(scope, normalizedActionLabel, playlistUri);
    if (match) {
      return match;
    }

    if (attempt < ACTION_MATCH_MAX_ATTEMPTS) {
      await wait(ACTION_MATCH_RETRY_DELAY_MS);
    }
  }

  return null;
}

export function findMenuAction(scope: ParentNode | null | undefined, label: string, playlistUri?: string | null) {
  if (!scope || typeof scope.querySelectorAll !== "function") return null;

  const { items, encore } = menuRows(scope);
  if (playlistUri) {
    for (const item of items) {
      const button = menuButton(item, encore);
      if (button && !isSearchRow(item) && getPlaylistUriFromRow(item) === playlistUri) {
        return { item, button };
      }
    }
  }

  const normalizedLabel = normalizePlaylistMatchText(label);
  for (const item of items) {
    const button = menuButton(item, encore);
    if (button && !isSearchRow(item) && normalizePlaylistMatchText(menuActionLabel(button)) === normalizedLabel) {
      return { item, button };
    }
  }
  return null;
}

export function collectMenuDebugDetails(scope: ParentNode | null | undefined) {
  if (!scope || typeof (scope as ParentNode).querySelectorAll !== "function") {
    return { availableLabels: [], availableUris: [] };
  }

  const availableLabels: string[] = [];
  const availableUris: string[] = [];

  const { items, encore } = menuRows(scope);
  for (const item of items) {
    const button = menuButton(item, encore);
    if (!button || isSearchRow(item) || isDivider(item, button)) {
      continue;
    }

    const label = menuActionLabel(button);
    if (label) {
      availableLabels.push(label);
    }

    const uri = getPlaylistUriFromRow(item);
    if (uri) {
      availableUris.push(uri);
    }
  }

  return { availableLabels, availableUris };
}

export async function resolveFolderSourceInMenu(
  rootMenu: HTMLElement,
  source: RootFolderSource
): Promise<{ folderItem: HTMLElement; folderButton: HTMLElement } | null> {
  let currentMenu = rootMenu;
  let currentMatch: { item: HTMLElement; button: HTMLElement } | null = null;

  for (const [index, segment] of source.pathSegments.entries()) {
    const match = findMenuAction(currentMenu, segment);
    if (!match) {
      return null;
    }

    currentMatch = match;

    if (index < source.pathSegments.length - 1) {
      const popup = await ensureNestedPopupReady(match.item, match.button);
      if (!popup) {
        return null;
      }

      currentMenu = popup.popupMenu;
    }
  }

  return currentMatch ? { folderItem: currentMatch.item, folderButton: currentMatch.button } : null;
}

export async function extractDirectAddablePlaylistEntries(popupMenu: HTMLElement) {
  const entries: NativePlaylistEntry[] = [];
  const rows = getMenuChildren(getMenuContentContainer(popupMenu));
  let next = 0;

  async function worker() {
    while (next < rows.length) {
      const index = next++;
      const row = rows[index];
      const button = getMenuItemButton(row);
      if (!button || isSearchRow(row) || isDivider(row, button)) continue;

      const hasSubmenu =
        button.getAttribute("aria-expanded") === "true" ||
        button.querySelector(".main-contextMenu-subMenuIcon") !== null ||
        button.getAttribute("aria-haspopup") === "menu";
      if (hasSubmenu) continue;

      const actionLabel = collapseWhitespace(row.querySelector(
        ".main-contextMenu-menuItemLabel, [data-encore-id='text'], .TypeElement-type-mesto"
      )?.textContent);
      if (!actionLabel || actionLabel.toLowerCase() === "new playlist" || isBlockedPlaylistName(actionLabel)) continue;

      const playlistUri = getPlaylistUriFromRow(row);
      if (playlistUri) {
        const allowed = playlistEligibility(playlistUri);
        if (!(isBoolean(allowed) ? allowed : await allowed)) continue;
      }

      entries[index] = {
        displayLabel: actionLabel,
        actionLabel,
        playlistUri,
        template: row.cloneNode(true) as HTMLElement,
        liveButton: button,
      };
    }
  }

  // One worker can finish cached rows synchronously. Start more only when
  // Spotify metadata is pending. The row indices preserve the display order.
  const workers = [];
  while (next < rows.length && workers.length < 4) workers.push(worker());
  await Promise.all(workers);
  return entries.filter(Boolean);
}
