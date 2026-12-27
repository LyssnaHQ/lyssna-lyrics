import { isString } from "../value-types";
import { ignoreFailure } from "../ignore-failure";
import { indexById } from "../index-by-id";
import { readLocal, tryWriteLocal } from "../local-storage";
import { assistRequest } from "../assist-request";
import { refreshSubmittedLyrics } from "../lyric-sources";
import { cachedLyssnaProfile, hasLyssnaSession, readLyssnaProfile } from "../lyssna-account";
import { readActAs, withActAs, type ActAs } from "../lyssna-act-as";
import { lyssnaRequest } from "../lyssna-api";
import type { LyssnaNotification } from "../lyssna-notifications";
import { isReviewDecision, isSelfApprovedSubmission, reviewDecisionLabel, timelineComments,
  type ReviewComment, type ReviewSubmission, type ReviewTimelineEvent } from "./review-api";
import type { ReviewRevision } from "./review-editor";
import { FormatFailure, type FormatOptions, type FormatReport } from "./format-check";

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
  return id && /^[a-zA-Z0-9]{22}$/.test(id) ? id : undefined;
}

type FeedbackSection = "to_review" | "changes_requested" | "approved" | "other";
export type SyncFeedbackItem = { id: string; title: string; label: string; date: string; section: FeedbackSection; songId?: string };
export type SyncFeedbackList = { items: SyncFeedbackItem[]; otherSubmissions?: SyncFeedbackItem[]; owned: Map<string, ReviewSubmission> };
export type FeedbackReviewer = { username: string; avatar?: string };

const idPath = (id: string) => `/v1/submissions/${encodeURIComponent(id)}`;

async function feedbackRequest(path: string, { accountId, ttml, reply, format }: { accountId?: string; ttml?: string; reply?: string; format?: FormatOptions & { assist?: import("./assist").AssistHints } } = {}) {
  const body = ttml !== undefined ? { ttml, ...format } : reply !== undefined ? { body: reply } : undefined;
  const response = await assistRequest(path, body, ttml === undefined ? undefined : "PUT", accountId);
  if (response?.ok) return response;
  if (!hasLyssnaSession() || response?.status === 401) throw new Error("Sign in to Lyssna in Settings to see feedback.");
  if (response?.status === 403) throw new Error("Sign in to Lyssna again from Settings to access feedback.");
  if (response?.status === 404) throw new Error("This submission is no longer available.");
  const problem = await response?.json().catch(ignoreFailure) as { error?: string; message?: string; check?: FormatReport } | undefined;
  if (problem?.error === "format_check_failed" && problem.check) throw new FormatFailure(problem.check);
  if (problem?.error === "no_changes") throw new Error("Make a change to the submitted lyrics before resending them.");
  if (ttml !== undefined && response?.status === 409) throw new Error("This submission closed. Your draft is still saved.");
  throw new Error(problem?.message || (ttml !== undefined ? "Couldn’t resend the lyrics. Your draft is still saved."
    : reply !== undefined ? "Couldn’t send your reply. Try again." : "Couldn’t load sync feedback. Try again."));
}

const sectionForStatus = (status: string): FeedbackSection =>
  status === "changes_requested" || status === "approved" ? status : "other";
const feedbackItem = (submission: ReviewSubmission, label: string): SyncFeedbackItem => ({
  id: submission.id, title: submission.song_title, label, date: submission.decided_at ?? submission.submitted_at,
  section: sectionForStatus(submission.status), songId: submission.song_id,
});
const hasDecisionFeedback = (submission: ReviewSubmission) =>
  submission.status === "approved" || submission.status === "changes_requested" || !!submission.decision_note?.trim();
// Parse each timestamp once, even when new activity reorders a long history.
export function newestFirst<T>(items: Iterable<T>, time: (item: T) => number) {
  const rows: { item: T; at: number }[] = [];
  let ordered = true;
  let last = Infinity;
  for (const item of items) {
    const at = time(item);
    // Keep invalid timestamps on the same stable sort path as mixed dates.
    if (!(at <= last)) ordered = false;
    last = at;
    rows.push({ item, at });
  }
  if (!ordered) rows.sort((a, b) => b.at - a.at);
  return rows.map(row => row.item);
}

const byFeedbackDate = (items: Iterable<SyncFeedbackItem>) => newestFirst(items, item => Date.parse(item.date));

function actingAdmin(actingAs: ActAs) {
  const account = cachedLyssnaProfile();
  if (account?.role !== "admin" || !account.id || readActAs()?.id !== actingAs.id) throw new Error("Select the user again from Account settings.");
  return account.id;
}

export async function listSyncFeedback(actingAs?: ActAs): Promise<SyncFeedbackList> {
  const path = "/v1/me/submissions?limit=200";
  const accountId = actingAs ? actingAdmin(actingAs) : undefined;
  let submissions = await (await feedbackRequest(actingAs ? withActAs(path, actingAs) : path, { accountId })).json() as ReviewSubmission[];
  if (actingAs) {
    // Older deployments ignore "as" on this route. Keep the previous lookup in that case.
    if (submissions.some(submission => submission.submitter_id !== actingAs.id)) {
      const params = new URLSearchParams({ status: "all", q: actingAs.username, limit: "200" });
      submissions = await (await feedbackRequest(`/v1/submissions?${params}`, { accountId })).json() as ReviewSubmission[];
    }
    submissions = submissions.filter(submission => submission.submitter_id === actingAs.id);
  }
  const visible = actingAs ? submissions.filter(submission => !isSelfApprovedSubmission(submission)) : submissions;
  const items = visible.filter(actingAs ? hasDecisionFeedback : item => item.status !== "pending")
    .map(item => feedbackItem(item, reviewDecisionLabel(item.status) ?? (actingAs ? "Reviewer note" : item.status)));
  return {
    items: byFeedbackDate(items),
    otherSubmissions: actingAs ? visible.filter(submission => !hasDecisionFeedback(submission)).map(submission =>
      feedbackItem(submission, reviewDecisionLabel(submission.status) ?? (submission.status === "pending" ? "Waiting for review" : "Submission"))) : undefined,
    owned: indexById(submissions),
  };
}

const notificationLabels = new Map([
  ["submission.approved", "Approved"], ["submission.rejected", "Rejected"], ["submission.changes_requested", "Changes requested"],
  ["submission.edited", "Updated by a reviewer"], ["submission.comment", "Reviewer comment"], ["submission.reply", "Submission reply"],
  ["submission.reverted", "Reverted"], ["submission.replaced", "Replaced"], ["link_proposal.approved", "Link proposal approved"],
  ["link_proposal.rejected", "Link proposal rejected"], ["tier.changed", "Lyssna tier changed"],
]);

export function notificationLabel(notification: LyssnaNotification) {
  if (notification.kind === "submission.edited" && notification.payload?.resubmitted) return "Resubmitted for review";
  return notificationLabels.get(notification.kind) ?? "Lyssna update";
}

export function isReviewerNotification(notification: LyssnaNotification) {
  return notification.kind === "submission.reply" || (notification.kind === "submission.edited" && notification.payload?.resubmitted === true);
}

export function notificationFeedbackSection(notification: LyssnaNotification, list?: SyncFeedbackList): FeedbackSection {
  const id = notification.payload?.submission_id;
  if (!id || !notification.kind.startsWith("submission.")) return "other";
  if (isReviewerNotification(notification)) return "to_review";
  const submission = list?.owned.get(id);
  if (submission && isSelfApprovedSubmission(submission)) return "other";
  return sectionForStatus(submission?.status ?? notification.kind.slice("submission.".length));
}

export function syncHistory(list: SyncFeedbackList, notifications: readonly LyssnaNotification[]) {
  const items = indexById(list.items);
  for (const notification of notifications) {
    if (!notification.kind.startsWith("submission.") || isReviewerNotification(notification)) continue;
    const id = notification.payload?.submission_id;
    if (!id) continue;
    const submission = list.owned.get(id);
    const existing = items.get(id);
    if (existing && Date.parse(existing.date) >= Date.parse(notification.created_at)) continue;
    items.set(id, {
      id, title: submission?.song_title || notification.payload.song || "Submission",
      label: (submission && !isSelfApprovedSubmission(submission) ? reviewDecisionLabel(submission.status) : undefined)
        ?? existing?.label ?? notificationLabel(notification),
      date: notification.created_at, section: notificationFeedbackSection(notification, list),
      songId: submission?.song_id ?? notification.payload.song_id,
    });
  }
  // A new comment on an older edit shouldn't replace the latest submission.
  const latest = new Map<string, SyncFeedbackItem>();
  for (const item of [...items.values(), ...(list.otherSubmissions ?? [])]) {
    const submission = list.owned.get(item.id);
    if (submission?.status === "pending") continue;
    const key = item.songId || `submission:${item.id}`;
    const previous = latest.get(key);
    const priorSubmission = previous && list.owned.get(previous.id);
    // Notification-only rows can predate the loaded submission history.
    if (priorSubmission && !submission) continue;
    if (previous && (priorSubmission || !submission) &&
      Date.parse(priorSubmission?.submitted_at ?? previous.date) >= Date.parse(submission?.submitted_at ?? item.date)) continue;
    latest.set(key, item);
  }
  const feedback: SyncFeedbackItem[] = [];
  const otherSubmissions: SyncFeedbackItem[] = [];
  for (const row of byFeedbackDate(latest.values())) {
    (items.has(row.id) ? feedback : otherSubmissions).push(row);
  }
  return { items: feedback, otherSubmissions };
}

export async function readSyncFeedback(id: string, actingAs?: ActAs) {
  const accountId = actingAs ? actingAdmin(actingAs) : (cachedLyssnaProfile() ?? await readLyssnaProfile())?.id;
  if (!accountId) throw new Error("Sign in to Lyssna in Settings to see feedback.");
  const path = idPath(id);
  const submission: ReviewSubmission = await (await feedbackRequest(actingAs ? withActAs(path, actingAs) : path, { accountId })).json();
  if (submission.submitter_id !== (actingAs?.id ?? accountId)) throw new Error("This submission belongs to another Lyssna account.");
  const timeline = async () => {
    const timelinePath = `${path}/timeline`;
    const response = await feedbackRequest(actingAs ? withActAs(timelinePath, actingAs) : timelinePath, { accountId });
    const { events } = await response.json() as { events: ReviewTimelineEvent[] };
    return events;
  };
  const note = submission.decision_note?.trim();
  // Changes requested stores the note on the submission and the reviewer on the timeline.
  const events = actingAs ? await timeline() : note && !submission.decided_by ? await timeline().catch(ignoreFailure) : undefined;
  const comments: ReviewComment[] = events ? timelineComments(events) : await (await feedbackRequest(`${path}/comments`, { accountId })).json();
  const decision = note ? events?.findLast(event => isReviewDecision(event) && event.note?.trim() === note) : undefined;
  return {
    submission, comments, reviewer: feedbackReviewer(decision?.actor_name, decision?.avatar_url),
    reviewerId: decision ? decision.actor_id : submission.decided_by,
  };
}

function feedbackReviewer(username: unknown, avatarUrl: unknown): FeedbackReviewer | undefined {
  if (!isString(username) || !username.trim()) return;
  const avatar = isString(avatarUrl) && avatarUrl.startsWith("https://") ? avatarUrl : undefined;
  return { username: username.trim(), avatar };
}

export async function readFeedbackReviewer(id: string, signal: AbortSignal) {
  const response = await lyssnaRequest(`/v1/users/${encodeURIComponent(id)}`, { waitForInstall: true, signal });
  if (!response?.ok) return;
  const profile = await response.json() as { username?: unknown; avatar_url?: unknown } | null;
  return feedbackReviewer(profile?.username, profile?.avatar_url);
}

export function canReviseSubmission(submission: ReviewSubmission) {
  return !!submission.head_revision_id && !submission.instrumental &&
    (submission.status === "changes_requested" || submission.status === "pending");
}

export async function replyToSyncFeedback(submission: ReviewSubmission, reply: string): Promise<ReviewComment> {
  const account = cachedLyssnaProfile() ?? await readLyssnaProfile();
  if (!account || account.id !== submission.submitter_id || readActAs()) {
    throw new Error("Sign in as the submitter to reply to this reviewer.");
  }
  return (await feedbackRequest(`${idPath(submission.id)}/comments`, { reply, accountId: account.id })).json();
}

export async function resendSync({ id, revision, submitterId }: ReviewRevision, track: { id: string; isrc?: string },
  ttml: string, format?: FormatOptions, assist?: import("./assist").AssistHints) {
  const account = await readLyssnaProfile();
  const actingAs = readActAs();
  const accountId = actingAs ? actingAdmin(actingAs) : account?.id;
  if (!submitterId || !accountId || (actingAs?.id ?? accountId) !== submitterId) {
    throw new Error("Switch to the Lyssna account that submitted these lyrics. Your draft is still saved.");
  }
  const result = await updateSync({ id, revision, submitterId }, ttml, { accountId, actingAs }, format, assist);
  const approved = result.status === "approved";
  if (result.head_revision_id && result.song_id) refreshSubmittedLyrics(track, {
    songId: result.song_id, revision: result.head_revision_id, base: revision, pending: !approved, ttml,
  });
  return { approved, message: approved ? `${result.song_title} is live on Lyssna.` : `${result.song_title} is waiting for review on Lyssna.` };
}

async function updateSync({ id, revision, submitterId }: ReviewRevision, ttml: string,
  { accountId, actingAs }: { accountId: string; actingAs?: ActAs }, format?: FormatOptions, assist?: import("./assist").AssistHints) {
  const path = idPath(id);
  const asAccount = (path: string) => actingAs ? withActAs(path, actingAs) : path;
  const head: ReviewSubmission = await (await feedbackRequest(asAccount(path), { accountId })).json();
  if (head.submitter_id !== submitterId || head.head_revision_id !== revision || !canReviseSubmission(head)) {
    throw new Error("This submission changed. Reopen it from Sync feedback. Your draft is still saved.");
  }
  if (readActAs()?.id !== actingAs?.id) throw new Error("The acting account changed. Your draft is still saved.");
  const response = await feedbackRequest(asAccount(`${path}/ttml`), { ttml, accountId, format: { ...format, assist } }).catch((error: unknown) => {
    if (error instanceof TypeError) throw new Error("Couldn’t confirm the update. Refresh Sync feedback before trying again.");
    throw error;
  });
  const result: ReviewSubmission = await response.json();
  window.dispatchEvent(new Event(syncFeedbackChanged));
  return { ...result, song_title: result.song_title || head.song_title };
}
