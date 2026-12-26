import { changedTreeMatches } from "./dom";

const MENU = "#context-menu, [role='menu']";
const LYRICS = ".lyssna-lyrics-view, #LyssnaLyricsPage, #SpicyLyricsPage";
const listeners = new Set<() => void>();
let observer: MutationObserver | undefined;

function affectsMenu(record: MutationRecord) {
  const target = record.target instanceof Element ? record.target : record.target.parentElement;
  if (target?.closest(LYRICS)) return false;
  return !!target?.closest(MENU) || changedTreeMatches(record, MENU);
}

// Share the document scan across profile, playlist and share menus. Run
// each controller in its own microtask so one failure cannot skip the rest.
export function observeMenus(update: () => void) {
  listeners.add(update);
  if (!observer) {
    observer = new MutationObserver(records => {
      if (!records.some(affectsMenu)) return;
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
