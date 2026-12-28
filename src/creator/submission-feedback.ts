import { readLocal, tryWriteLocal } from "../local-storage";
import { assistRequest } from "../assist-request";
import { cachedLyssnaProfile, hasLyssnaSession } from "../lyssna-account";
import { readActAs, type ActAs } from "../lyssna-act-as";
import { catalogueId } from "../spotify-song";
import type { LyssnaNotification } from "../lyssna-notifications";
import type { ReviewSubmission } from "./review-api";
import { submissionProblem, type FormatOptions } from "./format-report";

export const syncFeedbackChanged = "lyssna-lyrics:sync-feedback-changed";

// A song can have several Spotify releases. Keep the ID used for this
// submission even when the server omits an already linked track.
const uploadTrackKey = (account: string, id: string) => `lyssna.submitted-track.${account}.${id}`;
export function rememberSubmittedTrack(account: string, id: string, track: string) {
  tryWriteLocal(uploadTrackKey(account, id), track);
}

export function submittedTrack(account: string, row: ReviewSubmission) {
  const id = readLocal(uploadTrackKey(account, row.id)) ??
    (row.head_revision_id && readLocal(uploadTrackKey(account, row.head_revision_id)));
  return id && catalogueId.test(id) ? id : undefined;
}

export async function feedbackRequest(path: string, { accountId, ttml, reply, format }: { accountId?: string; ttml?: string; reply?: string; format?: FormatOptions & { assist?: import("./assist").AssistHints } } = {}) {
  const body = ttml !== undefined ? { ttml, ...format } : reply !== undefined ? { body: reply } : undefined;
  const response = await assistRequest(path, body, ttml === undefined ? undefined : "PUT", accountId);
  if (response?.ok) return response;
  if (!hasLyssnaSession() || response?.status === 401) throw new Error("Sign in to Lyssna in Settings to see feedback.");
  if (response?.status === 403) throw new Error("Sign in to Lyssna again from Settings to access feedback.");
  if (response?.status === 404) throw new Error("This submission is no longer available.");
  const problem = await submissionProblem(response);
  if (problem?.error === "no_changes") throw new Error("Make a change to the submitted lyrics before resending them.");
  if (ttml !== undefined && response?.status === 409) throw new Error("This submission closed. Your draft is still saved.");
  throw new Error(problem?.message || (ttml !== undefined ? "Couldn’t resend the lyrics. Your draft is still saved."
    : reply !== undefined ? "Couldn’t send your reply. Try again." : "Couldn’t load sync feedback. Try again."));
}

export function actingAdmin(actingAs: ActAs) {
  const account = cachedLyssnaProfile();
  if (account?.role !== "admin" || !account.id || readActAs()?.id !== actingAs.id) throw new Error("Select the user again from Account settings.");
  return account.id;
}

export function isReviewerNotification(notification: LyssnaNotification) {
  return notification.kind === "submission.reply" || (notification.kind === "submission.edited" && notification.payload?.resubmitted === true);
}

export function canReviseSubmission(submission: ReviewSubmission) {
  return !!submission.head_revision_id && !submission.instrumental &&
    (submission.status === "changes_requested" || submission.status === "pending");
}
