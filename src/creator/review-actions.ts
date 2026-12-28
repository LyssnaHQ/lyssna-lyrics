import {
  getReview, isReviewDecision, requestReview, reviewApproved, reviewDecisionLabel, submissionPath,
  type ReviewComment, type ReviewLockState, type ReviewSubmission, type ReviewTimelineEvent,
} from "./review-api";

export type ReviewAction = "approve" | "reject" | "request-changes";
export type RejectReason =
  "low_effort" | "wrong_song" | "duplicate" | "spam" | "other";

export const REJECT_REASONS: [RejectReason, string][] = [
  ["low_effort", "Low effort"],
  ["wrong_song", "Wrong song"],
  ["duplicate", "Duplicate"],
  ["spam", "Spam"],
  ["other", "Other"],
];
export const GRADES: [1 | 2 | 3, string][] = [
  [3, "Clean"],
  [2, "Minor fixes"],
  [1, "Heavy fixes"],
];

export const isReviewerActivity = (event: ReviewTimelineEvent) =>
  event.kind === "comment" || event.kind === "edited" || isReviewDecision(event);

export async function reviewHistory(offset: number, limit: number) {
  const maxOffset = 100_000; // The submissions API caps the offset here.
  const submissions = await getReview<ReviewSubmission[]>(`/v1/submissions?status=all&limit=${limit}&offset=${offset}`);
  return {
    items: submissions.filter(submission => reviewDecisionLabel(submission.status)),
    nextOffset: submissions.length === limit && offset < maxOffset ? Math.min(offset + limit, maxOffset) : undefined,
  };
}

async function writeReview<T>(path: string, body: object, accountId?: string, method?: "PUT"): Promise<T> {
  return (await requestReview(path, body, accountId, method)).json();
}

/** Takes a submission's review lock, or with takeover moves it from the reviewer holding it. */
export const takeReviewLock = (id: string, takeover = false) =>
  writeReview<ReviewLockState>(`${submissionPath(id)}/review-lock`, { takeover });
export async function releaseReviewLock(id: string) {
  await requestReview(`${submissionPath(id)}/review-lock`, undefined, undefined, "DELETE");
}
export const reviewComments = (id: string) =>
  getReview<ReviewComment[]>(`${submissionPath(id)}/comments`);
export const reviewTimeline = async (id: string, accountId?: string) =>
  (await getReview<{ events: ReviewTimelineEvent[] }>(`${submissionPath(id)}/timeline`, accountId)).events;
export const reviewVersions = (events: ReviewTimelineEvent[]) =>
  events.filter((event): event is ReviewTimelineEvent & { version: number; revision_id: string } =>
    !!event.revision_id && !!event.version).sort((a, b) => b.version - a.version);
export const addReviewComment = (id: string, body: string) =>
  writeReview<ReviewComment>(`${submissionPath(id)}/comments`, { body });

export async function decideReview(
  id: string,
  action: ReviewAction,
  decision: { grade?: number; reason?: RejectReason; note?: string },
  accountId: string,
) {
  const result = await writeReview<ReviewSubmission>(`${submissionPath(id)}/${action}`, decision, accountId);
  if (action === "approve" && !result.instrumental && result.submitter_id !== accountId)
    window.dispatchEvent(new CustomEvent(reviewApproved, { detail: accountId }));
  return result;
}

export async function submitReviewEdit(id: string, ttml: string, accountId: string, format?: import("./format-report").FormatOptions, assist?: import("./assist").AssistHints): Promise<ReviewSubmission> {
  return writeReview(`${submissionPath(id)}/ttml`, { ttml, assist, ...format }, accountId, "PUT");
}

export type RestoreLine = { op: "replace"; line: number; from: number }
  | { op: "insert"; after: number; from: number }
  | { op: "remove"; line: number };

export async function restoreReviewLine(submission: ReviewSubmission, from: string, op: RestoreLine,
  accountId: string): Promise<ReviewSubmission> {
  return writeReview(`${submissionPath(submission.id)}/restore-lines`, {
    head_revision_id: submission.head_revision_id, from_revision_id: from, ops: [op],
  }, accountId);
}
