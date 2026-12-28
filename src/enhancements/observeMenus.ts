import { changedTreeMatches, lyricsSelector } from "./dom";

const MENU = "#context-menu, [role='menu']";
const SCOPE = MENU + ", " + lyricsSelector;
const listeners = new Set<() => void>();
let observer: MutationObserver | undefined;

function affectsMenu(records: MutationRecord[]) {
  // A single render can replace many children of the same parent.
  let previous: Element | null = null;
  let lyrics: Element | null = null;
  for (const record of records) {
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    if (target !== previous) {
      previous = target;
      if (lyrics?.contains(target)) continue;
      const scope = target?.closest(SCOPE);
      // Menus nested inside the lyrics view also belong to the plugin.
      lyrics = scope?.closest(lyricsSelector) ?? null;
      if (scope && !lyrics) return true;
    }
    if (!lyrics && changedTreeMatches(record, MENU)) return true;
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
