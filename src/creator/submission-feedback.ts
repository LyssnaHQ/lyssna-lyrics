import { hasLyssnaSession, lyssnaAccountRequest, readLyssnaProfile } from "../lyssna-account";
import { reviewDecisionLabel, type ReviewComment, type ReviewSubmission } from "./review-api";
import type { ReviewRevision } from "./review-editor";

export const syncFeedbackChanged = "lyssna-lyrics:sync-feedback-changed";

type FeedbackNotification = {
  kind: string;
  payload: { submission_id?: string; song?: string };
  created_at: string;
};

export type SyncFeedbackItem = { id: string; title: string; label: string; date: string };

const idPath = (id: string) => `/v1/submissions/${encodeURIComponent(id)}`;

async function feedbackRequest(path: string, update?: { ttml: string; accountId: string }) {
  const response = await lyssnaAccountRequest(path, update && { ttml: update.ttml }, update ? "PUT" : undefined, update?.accountId);
  if (response?.ok) return response;
  if (!hasLyssnaSession() || response?.status === 401) throw new Error("Sign in to Lyssna in Settings to see feedback.");
  if (response?.status === 403) throw new Error("Sign in to Lyssna again from Settings to access feedback.");
  if (response?.status === 404) throw new Error("This submission is no longer available.");
  const problem = await response?.json().catch(() => undefined) as { error?: string; message?: string } | undefined;
  if (problem?.error === "no_changes") throw new Error("Make a change to the submitted lyrics before resending them.");
  if (update && response?.status === 409) throw new Error("This submission closed. Your draft is still saved.");
  throw new Error(problem?.message || (update ? "Couldn’t resend the lyrics. Your draft is still saved." : "Couldn’t load sync feedback. Try again."));
}

export async function listSyncFeedback() {
  const [submissions, notifications] = await Promise.all([
    feedbackRequest("/v1/me/submissions?limit=200").then(response => response.json() as Promise<ReviewSubmission[]>),
    feedbackRequest("/v1/me/notifications?limit=200").then(response => response.json() as Promise<FeedbackNotification[]>),
  ]);
  const owned = new Map(submissions.map(submission => [submission.id, submission]));
  const items = new Map<string, SyncFeedbackItem>();
  for (const submission of submissions) {
    if (submission.status !== "changes_requested" && !submission.decision_note?.trim()) continue;
    items.set(submission.id, {
      id: submission.id, title: submission.song_title,
      label: reviewDecisionLabel(submission.status) ?? "Reviewer note",
      date: submission.decided_at ?? submission.submitted_at,
    });
  }
  for (const notification of notifications) {
    if (notification.kind !== "submission.comment") continue;
    const id = notification.payload?.submission_id;
    if (!id) continue;
    const submission = owned.get(id);
    const existing = items.get(id);
    if (existing && Date.parse(existing.date) >= Date.parse(notification.created_at)) continue;
    items.set(id, {
      id, title: submission?.song_title || notification.payload.song || "Submission",
      label: existing?.label ?? "Reviewer comment", date: notification.created_at,
    });
  }
  return [...items.values()].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

export async function readSyncFeedback(id: string) {
  const [account, submission] = await Promise.all([
    readLyssnaProfile(), feedbackRequest(idPath(id)).then(response => response.json() as Promise<ReviewSubmission>),
  ]);
  if (!account || submission.submitter_id !== account.id) throw new Error("This submission belongs to another Lyssna account.");
  const comments: ReviewComment[] = await (await feedbackRequest(`${idPath(id)}/comments`)).json();
  return { submission, comments };
}

export function canReviseSubmission(submission: ReviewSubmission) {
  return !!submission.head_revision_id && !submission.instrumental &&
    (submission.status === "changes_requested" || submission.status === "pending");
}

export async function resendSync({ id, revision, submitterId }: ReviewRevision, ttml: string) {
  const account = await readLyssnaProfile();
  if (!submitterId || account?.id !== submitterId) throw new Error("Sign in with the Lyssna account that submitted these lyrics.");
  const path = idPath(id);
  const head: ReviewSubmission = await (await feedbackRequest(path)).json();
  if (head.submitter_id !== submitterId || head.head_revision_id !== revision || !canReviseSubmission(head)) {
    throw new Error("This submission changed. Reopen it from Sync feedback. Your draft is still saved.");
  }
  const response = await feedbackRequest(`${path}/ttml`, { ttml, accountId: submitterId }).catch((error: unknown) => {
    if (error instanceof TypeError) throw new Error("Couldn’t confirm the update. Refresh Sync feedback before trying again.");
    throw error;
  });
  const result: ReviewSubmission = await response.json();
  window.dispatchEvent(new Event(syncFeedbackChanged));
  return { approved: false as const, message: `${result.song_title || head.song_title} is waiting for review on Lyssna.` };
}
