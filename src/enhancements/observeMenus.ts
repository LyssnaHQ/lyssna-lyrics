import { changedTreeMatches } from "./dom";

const MENU = "#context-menu, [role='menu']";
const LYRICS = ".lyssna-lyrics-view, #LyssnaLyricsPage, #SpicyLyricsPage";
const SCOPE = MENU + ", " + LYRICS;
const listeners = new Set<() => void>();
let observer: MutationObserver | undefined;

function affectsMenu(records: MutationRecord[]) {
  // A single render can replace many children of the same parent.
  let previous: Element | null = null;
  let inLyrics = false;
  for (const record of records) {
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    if (target !== previous) {
      previous = target;
      const scope = target?.closest(SCOPE);
      // Menus nested inside the lyrics view also belong to the plugin.
      if (scope && !scope.closest(LYRICS)) return true;
      inLyrics = !!scope;
    }
    if (!inLyrics && changedTreeMatches(record, MENU)) return true;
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
