import { elementsChanged, ignoredRoot } from "./enhancements/dom";
import { lyssnaPerformanceEnabled, subscribeSettings } from "./enhancements/config";

/** Text changes and updates inside Lyssna surfaces cannot move playbar slots. */
export function watchPlaybar(view: Window & typeof globalThis, sync: () => void) {
  sync();
  const observer = new view.MutationObserver(records => {
    if (affectsLayout(records)) sync();
  });
  observer.observe(view.document.body, { childList: true, subtree: true });
  return observer;
}

function affectsLayout(records: MutationRecord[]) {
  let previous: Node | undefined;
  let lyrics: Element | null = null;
  for (const record of records) {
    if (record.type === "childList" && !elementsChanged(record)) continue;
    if (previous === record.target) continue;
    previous = record.target;
    lyrics = ignoredRoot(previous, lyrics, ".lyssna-lyrics-view");
    if (!lyrics) return true;
  }
  return false;
}

/** Reattach plugin surfaces when Spotify replaces native controls or panels. */
export function watchHostLayout(sync: () => void) {
  let grouped = lyssnaPerformanceEnabled();
  let frame = 0;
  function flush() {
    frame = 0;
    sync();
  }
  const unsubscribe = subscribeSettings(() => {
    grouped = lyssnaPerformanceEnabled();
    if (!grouped && frame) {
      window.cancelAnimationFrame(frame);
      flush();
    }
  });
  const observer = new MutationObserver(records => {
    if (!grouped) return sync();
    if (!frame && affectsLayout(records)) frame = window.requestAnimationFrame(flush);
  });
  // Peek can close or reopen without changing the sidebar children.
  observer.observe(document.body, {
    childList: true, subtree: true, attributeFilter: ["data-spotify-plus-peek-hidden"],
  });
  return () => {
    observer.disconnect();
    window.cancelAnimationFrame(frame);
    unsubscribe();
  };
}
