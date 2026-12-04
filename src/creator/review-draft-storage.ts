import { GRADES, REJECT_REASONS, type RejectReason, type ReviewAction, type ReviewSubmission } from "./review-api";

export const reviewNoteLimit = 2000;

export type ReviewDecisionDraft = {
  note: string;
  outcome: ReviewAction;
  grade: 1 | 2 | 3;
  reason: RejectReason;
};

export function reviewDraftKeys(account: string | undefined, submission: ReviewSubmission) {
  const key = account && `lyssna-lyrics.review-draft.${account}.${submission.id}`;
  return {
    replyKey: key && `${key}.reply`,
    decisionKey: key && `${key}.decision.${submission.head_revision_id ?? "instrumental"}`,
  };
}

export function readReviewDraftText(key: string | undefined) {
  if (!key) return "";
  try { return localStorage.getItem(key) ?? ""; }
  catch { return ""; }
}

export function readReviewDecisionDraft(key: string | undefined): ReviewDecisionDraft {
  let saved: Partial<ReviewDecisionDraft> | undefined;
  try { saved = JSON.parse(readReviewDraftText(key)); }
  catch { /* Start with the default decision. */ }
  return {
    note: typeof saved?.note === "string" ? saved.note.slice(0, reviewNoteLimit) : "",
    outcome: saved?.outcome === "request-changes" || saved?.outcome === "reject" ? saved.outcome : "approve",
    grade: GRADES.find(([grade]) => grade === saved?.grade)?.[0] ?? 3,
    reason: REJECT_REASONS.find(([reason]) => reason === saved?.reason)?.[0] ?? "low_effort",
  };
}

export function saveReviewDraftText(key: string | undefined, text: string, expected?: string) {
  if (!key) return;
  try {
    if (expected !== undefined && localStorage.getItem(key) !== expected) return;
    if (text) localStorage.setItem(key, text);
    else localStorage.removeItem(key);
  } catch { /* Keep the draft in memory while storage is unavailable. */ }
}
