import { useSyncExternalStore } from "react";
import { replaceLocalTtmlWords } from "../local-lyrics";
import type { ReviewSubmission } from "./review-api";
import type { ReviewQuote } from "./review-quotes";
import { defaultMetadata, timedTextEdits, type CreatorLine, type MetaEntry, type SongMeta } from "./ttml-creator-model";
import type { Lyrics, Track } from "./types";

export type ReviewOpen = {
  submission: ReviewSubmission;
  uri: string;
  ttml: string;
  positionMs?: number;
  resumeDraft?: boolean;
  useSongDraft?: boolean;
  submitterId?: string;
};

export type ReviewRevision = { id: string; revision: string; submitterId?: string };
export type ReviewPreview = { uri: string; submission: ReviewRevision; lyrics: Lyrics; edit: ReviewOpen };

export function matchesReview(revision: ReviewRevision | undefined, submission: ReviewSubmission) {
  return !!revision && revision.id === submission.id && revision.revision === submission.head_revision_id;
}

export type ReviewDraft = {
  uri: string;
  lines: CreatorLine[];
  open: boolean;
  ready: boolean;
  submission: ReviewRevision & { changed: boolean };
  save(): string;
};

export type SongDraftPreview = { song: Track; lines: CreatorLine[]; metadata?: MetaEntry[] };

export function reviewMetadata(song: SongMeta, lyrics: Lyrics) {
  const metadata = defaultMetadata(song);
  if (lyrics.songwriters?.length && !metadata.some(entry => entry.key === "songwriters")) {
    metadata.push({ key: "songwriters", values: lyrics.songwriters });
  }
  return metadata;
}

export function reviewTtmlWithEdits(original: { ttml: string; lines: CreatorLine[]; entries: MetaEntry[] },
  lines: CreatorLine[], entries: MetaEntry[], rewritten: string) {
  if (JSON.stringify(entries) === JSON.stringify(original.entries)) {
    const edits = timedTextEdits(original.lines, lines);
    if (edits?.length) return replaceLocalTtmlWords(original.ttml, edits) ?? rewritten;
  }
  return rewritten;
}

type ReviewQuoteContext = {
  uri: string;
  id: string;
  revision?: string;
  comment(quote: ReviewQuote): void;
};

/** The editor and the Spotify sidebar have independent lifetimes. */
export function createReviewEditor() {
  let request: ReviewOpen | undefined;
  let draft: ReviewDraft | undefined;
  let songDraftPreview: SongDraftPreview | undefined;
  let quoteContext: ReviewQuoteContext | undefined;
  const listeners = new Set<() => void>();
  const update = () => listeners.forEach(listener => listener());
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    request: () => request,
    draft: () => draft,
    songDraftPreview: () => songDraftPreview,
    showSongDraftPreview(preview: SongDraftPreview) {
      songDraftPreview = preview;
      update();
      return () => {
        if (songDraftPreview !== preview) return;
        songDraftPreview = undefined;
        update();
      };
    },
    quoteContext: () => quoteContext,
    registerQuoteContext(context: ReviewQuoteContext) {
      quoteContext = context;
      update();
      return () => {
        if (quoteContext !== context) return;
        quoteContext = undefined;
        update();
      };
    },
    open(next: ReviewOpen) {
      request = next;
      update();
    },
    cancel(expected = request) {
      if (!request || request !== expected) return;
      request = undefined;
      update();
    },
    publish(next?: ReviewDraft) {
      if (draft === next) return;
      draft = next;
      update();
    },
    closeDraft() {
      if (!draft?.open) return;
      draft = { ...draft, open: false };
      update();
    },
  };
}

export type ReviewEditor = ReturnType<typeof createReviewEditor>;

const noQuoteContext = () => undefined;
const noReviewSubscription = () => () => {};

export function useReviewComments(editor: ReviewEditor | undefined, uri: string | undefined,
  submission?: { id: string; revision?: string }) {
  const context = useSyncExternalStore(editor?.subscribe ?? noReviewSubscription, editor?.quoteContext ?? noQuoteContext);
  if (!context || context.uri !== uri) return;
  if (submission && (context.id !== submission.id || context.revision !== submission.revision)) return;
  return context.comment;
}
