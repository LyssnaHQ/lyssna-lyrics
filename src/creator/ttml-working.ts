import { creatorPreferenceChanged } from "./preference-event";
import { useMemo, useSyncExternalStore } from "react";
import type { SongDraftPreview } from "./review-editor";
import { type CreatorLine, toLyrics } from "./ttml-creator-model";
import type { Lyrics } from "./types";

const working = new Map<string, LiveDraft>();
type LiveDraft = {
  lines: CreatorLine[];
  displayLines: CreatorLine[];
  songwriters?: string[];
  edited: boolean;
  previewOnClose: boolean;
  matchesSource: boolean;
  songDraft?: SongDraftPreview;
  submittedLyrics?: Lyrics;
};
const live = new Map<string, LiveDraft>();
const dismissed = new Map<string, { scope: "main" | "all"; lines?: CreatorLine[] }>();
export const liveDraftChanged = "lyssna-lyrics:live-draft-changed";

export function dismissDraft(uri: string, everywhere = false) {
  const scope = everywhere || dismissed.get(uri)?.scope === "all" ? "all" : "main";
  dismissed.set(uri, { scope, lines: live.get(uri)?.lines });
  window.dispatchEvent(new CustomEvent(liveDraftChanged, { detail: uri }));
}

const SHOW_KEY = "lyssna.ttml-show-preview";

export function showsPreview() {
  try {
    return localStorage.getItem(SHOW_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setShowsPreview(on: boolean) {
  try {
    localStorage.setItem(SHOW_KEY, on ? "1" : "0");
    creatorPreferenceChanged();
  } catch {
    // Without storage the choice lasts until Lyssna restarts.
  }
  shown = on;
  window.dispatchEvent(new Event(liveDraftChanged));
}

let shown = showsPreview();

// Detached previews follow the open editor, including its initial lyrics.
export function showLive(uri: string, draft: LiveDraft) {
  const previous = live.get(uri);
  if (previous?.lines === draft.lines && previous.displayLines === draft.displayLines &&
      previous.edited === draft.edited && previous.previewOnClose === draft.previewOnClose &&
      previous.matchesSource === draft.matchesSource && previous.songwriters === draft.songwriters &&
      previous.songDraft?.song === draft.songDraft?.song && previous.songDraft?.assist === draft.songDraft?.assist && previous.submittedLyrics === draft.submittedLyrics) return;
  live.set(uri, draft);
  window.dispatchEvent(new CustomEvent(liveDraftChanged, { detail: uri }));
}

export function publishDraftPreview(uri: string, requested = false) {
  const draft = live.get(uri);
  if (!draft) return;
  // Resetting to the original in Creator supersedes a previously published edit.
  if (!requested && draft.matchesSource && !draft.submittedLyrics && working.delete(uri)) {
    window.dispatchEvent(new CustomEvent(liveDraftChanged, { detail: uri }));
    return;
  }
  const dismissal = dismissed.get(uri);
  const dismissedEverywhere = dismissal?.scope === "all" && dismissal.lines === draft.lines;
  const updatingReviewPreview = !dismissal && draft.submittedLyrics && working.get(uri)?.submittedLyrics === draft.submittedLyrics;
  if (!requested && (dismissedEverywhere || (!draft.previewOnClose && !updatingReviewPreview))) return;
  dismissed.delete(uri);
  if (draft.lines.length) working.set(uri, draft);
  else working.delete(uri);
  window.dispatchEvent(new CustomEvent(liveDraftChanged, { detail: uri }));
}

export function dismissSubmittedDraft(uri: string, lines: CreatorLine[]) {
  if (live.get(uri)?.lines !== lines) return false;
  dismissDraft(uri, true);
  return true;
}

function draftPreview(uri: string | undefined, detached: boolean) {
  if (!uri) return null;
  const dismissal = dismissed.get(uri);
  const draft = live.get(uri);
  if (!detached && (!shown || dismissal)) return null;
  if (detached && dismissal?.scope === "all" && (!draft?.edited || draft.lines === dismissal.lines)) return null;
  const preview = (detached ? draft : undefined) ?? working.get(uri);
  if (!preview?.lines.length) return null;
  return preview;
}

function subscribeDraft(update: () => void) {
  window.addEventListener(liveDraftChanged, update);
  return () => window.removeEventListener(liveDraftChanged, update);
}

export function useDraftPreview(uri: string | undefined, detached = false) {
  const preview = useSyncExternalStore(subscribeDraft, () => draftPreview(uri, detached));
  return useMemo(() => {
    if (!preview) return null;
    const lyrics = toLyrics(preview.displayLines, preview.songwriters);
    return lyrics.lines.length ? { lyrics, songDraft: preview.songDraft, submittedLyrics: preview.submittedLyrics } : null;
  }, [preview]);
}
