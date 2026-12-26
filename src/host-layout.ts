import { lyssnaPerformanceEnabled, subscribeSettings } from "./enhancements/config";

function containsElement(nodes: NodeList) {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].nodeType === Node.ELEMENT_NODE) return true;
  }
  return false;
}

function elementsChanged(record: MutationRecord) {
  return containsElement(record.addedNodes) || containsElement(record.removedNodes);
}

/** Elapsed time and other text replacements cannot move a playbar slot. */
export function watchPlaybar(view: Window & typeof globalThis, sync: () => void) {
  sync();
  const observer = new view.MutationObserver(records => {
    if (records.some(elementsChanged)) sync();
  });
  observer.observe(view.document.body, { childList: true, subtree: true });
  return observer;
}

function affectsLayout(record: MutationRecord) {
  if (record.type === "childList" && !elementsChanged(record)) return false;
  const target = record.target;
  return !(target instanceof Element && target.closest(".lyssna-lyrics-view"));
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
    if (!frame && records.some(affectsLayout)) frame = window.requestAnimationFrame(flush);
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
