import { tryReadLocal } from "../local-storage";
import { isString } from "../value-types";
import { unpackText } from "./unpack-text";
import type { CreatorLine, MetaEntry } from "./ttml-creator-model";
import type { Track } from "./types";
import type { AppleOriginal } from "../lyssna/types";
import type { ReviewRevision } from "./review-editor";

// Keep the latest edit synchronous so closing a window cannot lose it.
// Creator and Review share the same snapshot, including failed writes.
export const DRAFT_PREFIX = "lyssna.ttml-draft.";

export interface Draft {
  lines: CreatorLine[];
  text: string;
  metadata?: MetaEntry[];
  appleOriginal?: AppleOriginal;
  assist?: import("./assist").DraftAssist;
  review?: ReviewRevision;
  automationPaused?: boolean;
  savedAt?: number;
  song?: Track;
}

export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  try {
    const draft = JSON.parse(unpackText(raw)) as Draft;
    return Array.isArray(draft.lines) && isString(draft.text)
      ? draft
      : null;
  } catch {
    return null;
  }
}

// Keep the latest edit across track switches if Spotify denies a write.
const unsaved = new Map<string, string | null>();
export const hasUnsavedDraft = (uri: string) => unsaved.has(uri);
export const draftSnapshot = (uri: string) => unsaved.has(uri) ? unsaved.get(uri)! : tryReadLocal(DRAFT_PREFIX + uri);
export const loadDraft = (uri: string) => parseDraft(draftSnapshot(uri));

const draftChanges = new Set<(uri: string) => void>();
export function watchDraft(uri: string, update: () => void) {
  const changed = (song: string) => { if (song === uri) update(); };
  const stored = (event: StorageEvent) => {
    if (event.key === null || event.key === DRAFT_PREFIX + uri) update();
  };
  draftChanges.add(changed);
  window.addEventListener("storage", stored);
  return () => {
    draftChanges.delete(changed);
    window.removeEventListener("storage", stored);
  };
}

export function publishDraftWrite(uri: string, raw: string | null, saved: boolean) {
  if (saved) unsaved.delete(uri);
  else unsaved.set(uri, raw);
  draftChanges.forEach(changed => changed(uri));
}
