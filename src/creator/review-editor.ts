import { useSyncExternalStore } from "react";
import { lowercaseSections } from "./song-parts";
import { preserveLocalTtmlBounds, replaceLocalTtmlWords } from "../local-lyrics";
import type { ReviewSubmission } from "./review-api";
import type { ReviewQuote } from "./review-quotes";
import { defaultMetadata, joinHyphenated, textOf, timedTextEdits, type CreatorLine, type CreatorUnit, type MetaEntry, type SongMeta } from "./ttml-creator-model";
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
export type ReviewPreview = { uri: string; submission: ReviewRevision; lyrics: Lyrics } & (
  | { edit: ReviewOpen; historical?: never; exact?: boolean }
  | { edit?: never; historical: { revision: string; version: number; ttml: string }; exact: true }
);

export function matchesReview(revision: ReviewRevision | undefined, submission: ReviewSubmission) {
  return !!revision && revision.id === submission.id && revision.revision === submission.head_revision_id;
}

export type ReviewDraft = {
  assist?: import("./assist").DraftAssist;
  format?: import("./format-check").FormatOptions;
  uri: string;
  songwriters?: string[];
  lines: CreatorLine[];
  open: boolean;
  ready: boolean;
  submission: ReviewRevision & { changed: boolean };
  save(): string;
};

export type SongDraftPreview = { assist?: import("./assist").DraftAssist; song: Track; lines: CreatorLine[] };

export function resumeReviewLines(loaded: CreatorLine[], saved: CreatorLine[]) {
  return joinHyphenated(saved.map((line, index) => {
    const source = loaded[index];
    const timing = source?.lineTiming;
    const [unit] = line.units;
    // A saved review may still have the original whole-line span as one word.
    if (!timing || line.units.length !== 1 || source.units.length < 2 ||
        unit.start !== timing.start || unit.end !== timing.end ||
        unit.roman || unit.sungBy || unit.text !== textOf(source)) return line;
    return { ...line, lineTiming: timing, units: source.units };
  }));
}

const compactText = (text: string) => text.replace(/\s+/gu, "");
const wordKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") || text;

function reviewUnits(submitted: CreatorUnit[], draft: CreatorUnit[]) {
  const originalText = submitted.map(unit => compactText(unit.text)).join("");
  const draftText = draft.map(unit => compactText(unit.text)).join("");
  if (originalText === draftText) {
    // A draft may merge or split syllables. Keep the submission's spans and map voices by text position.
    let draftIndex = 0;
    let draftEnd = compactText(draft[0].text).length;
    let end = 0;
    const units: CreatorUnit[] = [];
    for (const unit of submitted) {
      const voice = draft[draftIndex].sungBy;
      end += compactText(unit.text).length;
      while (end > draftEnd) {
        const next = draft[++draftIndex];
        if (next.sungBy !== voice) return;
        draftEnd += compactText(next.text).length;
      }
      units.push({ ...unit, sungBy: voice });
      if (end === draftEnd && draftIndex + 1 < draft.length)
        draftEnd += compactText(draft[++draftIndex].text).length;
    }
    return units;
  }
  if (submitted.length !== draft.length) return;
  const anchors = submitted.filter((unit, index) => wordKey(unit.text) === wordKey(draft[index].text));
  if (anchors.length <= submitted.length / 2) return;
  return submitted.map((unit, index) => ({ ...unit, text: draft[index].text, sungBy: draft[index].sungBy }));
}

/** A standalone draft carries no timing edits tied to this submission. */
export function applySongDraftToReview(submitted: CreatorLine[], draft: CreatorLine[]): CreatorLine[] | undefined {
  const lines: CreatorLine[] = [];
  const useDraftSections = draft.some(line => line.part);
  let row = 0;
  for (const line of draft) {
    if (!line.units.length) {
      lines.push(line);
      continue;
    }
    const original = submitted[row++];
    if (!original) return;
    const units = reviewUnits(original.units, line.units);
    if (!units) return;
    lines.push({ ...original, units, ...(useDraftSections && { part: line.part, singer: line.singer, voiceColors: line.voiceColors }), sungBy: line.sungBy,
      background: line.background, opposite: line.opposite });
  }
  if (row === submitted.length) return lines;
}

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
    const textEdit = edits?.length ? replaceLocalTtmlWords(original.ttml, edits, lowercaseSections(lines)) : undefined;
    if (textEdit) return textEdit;
  }
  return rewritten ? preserveLocalTtmlBounds(original.ttml, rewritten) : rewritten;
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
