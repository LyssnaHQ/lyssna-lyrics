import { elementsChanged, ignoredRoot } from "./enhancements/dom";
import { lyssnaPerformanceEnabled, subscribeSettings } from "./enhancements/config";

/** Text changes and updates inside Lyssna surfaces cannot move playbar slots. */
export function watchPlaybar(view: Window & typeof globalThis, sync: () => void) {
  sync();
  const observer = new view.MutationObserver(records => {
    if (layoutChange(records)) sync();
  });
  observer.observe(view.document.body, { childList: true, subtree: true });
  return observer;
}

// Only the known desktop grid guarantees the two content columns are
// siblings of both Now Playing and the playbar. Keep other layouts intact.
const contentColumn = ".Root__top-container > :is(.Root__main-view, .Root__nav-bar)";
function layoutChange(records: MutationRecord[], separateContent = false) {
  let previous: Node | undefined;
  let lyrics: Element | null = null;
  let content: Element | null = null;
  for (const record of records) {
    if (record.type !== "childList") return "all";
    if (previous === record.target || content?.contains(record.target) || !elementsChanged(record)) continue;
    previous = record.target;
    lyrics = ignoredRoot(previous, lyrics, ".lyssna-lyrics-view");
    if (lyrics) continue;
    if (!separateContent || !(previous instanceof Element)) return "all";
    content = previous.closest(contentColumn);
    if (!content) return "all";
  }
  if (content) return "content";
}

/** Reattach plugin surfaces when Spotify replaces native controls or panels. */
export function watchHostLayout(sync: (includeSidebar: boolean) => void) {
  let grouped = lyssnaPerformanceEnabled();
  let frame = 0;
  let pending: ReturnType<typeof layoutChange>;
  function flush() {
    const includeSidebar = pending !== "content";
    pending = undefined;
    frame = 0;
    sync(includeSidebar);
  }
  const unsubscribe = subscribeSettings(() => {
    grouped = lyssnaPerformanceEnabled();
    if (!grouped && frame) {
      window.cancelAnimationFrame(frame);
      pending = "all";
      flush();
    }
  });
  const observer = new MutationObserver(records => {
    if (!grouped) return sync(true);
    if (pending === "all") return;
    const change = layoutChange(records, true);
    if (!change) return;
    pending = change;
    if (!frame) frame = window.requestAnimationFrame(flush);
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
