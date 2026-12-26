import { createChangeListeners } from "../change-listeners";
import { readLocalJson, writeLocalJson } from "../local-storage";
export const ignoreReasons = [
  "Don't know the language",
  "Not interested",
  "Don't know the song",
  "Can't play it",
] as const;

type IgnoreReason = (typeof ignoreReasons)[number] | "Ignored";

const key = "lyssna-lyrics.review-ignored";
const listeners = createChangeListeners();

function load() {
  try {
    const saved = readLocalJson(key, {}) as Record<string, IgnoreReason> | null;
    return new Map(Object.entries(saved ?? {}).filter(([, reason]) =>
      reason === "Ignored" || ignoreReasons.some(option => option === reason)));
  } catch {
    return new Map<string, IgnoreReason>();
  }
}

let ignored = load();

function save(next: Map<string, IgnoreReason>) {
  ignored = next;
  try { writeLocalJson(key, Object.fromEntries(ignored)); }
  catch { /* Keep the list for this session when storage is unavailable. */ }
  listeners.notify();
}

export const ignoredReviews = {
  subscribe: listeners.subscribe,
  all: () => ignored as ReadonlyMap<string, IgnoreReason>,
  ignore(id: string, reason: IgnoreReason = "Ignored") {
    save(new Map(ignored).set(id, reason));
  },
  restore(id: string) {
    const next = new Map(ignored);
    if (next.delete(id)) save(next);
  },
};
