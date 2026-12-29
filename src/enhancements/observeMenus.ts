import { changedTreeMatches, createScopeLookup, elementsChanged, lyricsSelector } from "./dom";

const MENU = "#context-menu, [role='menu']";
const SCOPE = MENU + ", " + lyricsSelector;
const listeners = new Set<() => void>();
let observer: MutationObserver | undefined;

function affectsMenu(records: MutationRecord[]) {
  // Only child lists below body are observed, so every target is an element.
  // A text-only replacement matters only inside an existing Spotify menu.
  if (records.length === 1 && !elementsChanged(records[0])) {
    const target = records[0].target as Element;
    return !!target.closest(MENU) && !target.closest(lyricsSelector);
  }

  const findScope = createScopeLookup(SCOPE);
  let lyrics: Element | null = null;
  for (const record of records) {
    const target = record.target as Element;
    if (lyrics?.contains(target)) continue;
    const scope = findScope(target);
    if (scope) {
      // The plugin's own menus are nested inside the lyrics view.
      lyrics = scope.closest(lyricsSelector);
      if (!lyrics) return true;
      continue;
    }
    if (changedTreeMatches(record, MENU)) return true;
  }
  return false;
}

// Share the document scan across profile, playlist and share menus. Run
// each controller in its own microtask so one failure cannot skip the rest.
export function observeMenus(update: () => void) {
  listeners.add(update);
  if (!observer) {
    observer = new MutationObserver(records => {
      if (!affectsMenu(records)) return;
      for (const listener of listeners) queueMicrotask(listener);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  return () => {
    listeners.delete(update);
    if (listeners.size) return;
    observer?.disconnect();
    observer = undefined;
  };
}
