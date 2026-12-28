import { isString } from "../value-types";
import { ignoreFailure } from "../ignore-failure";
import { indexById } from "../index-by-id";
import { cachedLyssnaProfile, readLyssnaProfile } from "../lyssna-account";
import { readActAs, withActAs, type ActAs } from "../lyssna-act-as";
import { lyssnaRequest } from "../lyssna-api";
import type { LyssnaNotification } from "../lyssna-notifications";
import { submissionPath, type ReviewComment, type ReviewSubmission, type ReviewTimelineEvent } from "./review-api";
import { isReviewDecision, isSelfApprovedSubmission, reviewDecisionLabel, timelineComments } from "./review-timeline";
import { actingAdmin, feedbackRequest, isReviewerNotification } from "./submission-feedback";

type FeedbackSection = "changes_requested" | "approved" | "other";
export type SyncFeedbackItem = { id: string; title: string; label: string; date: number; section: FeedbackSection; songId?: string };
export type SyncFeedbackList = { items: SyncFeedbackItem[]; otherSubmissions?: ReviewSubmission[]; owned: Map<string, ReviewSubmission> };
export type FeedbackReviewer = { username: string; avatar?: string };

const sectionForStatus = (status: string): FeedbackSection =>
  status === "changes_requested" || status === "approved" ? status : "other";
const feedbackItem = (submission: ReviewSubmission, label: string): SyncFeedbackItem => ({
  id: submission.id, title: submission.song_title, label, date: Date.parse(submission.decided_at ?? submission.submitted_at),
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

const byFeedbackDate = (a: SyncFeedbackItem, b: SyncFeedbackItem) => b.date - a.date;
const submittedAt = (submission: ReviewSubmission | undefined, item: SyncFeedbackItem) =>
  submission?.submitted_at == null ? item.date : Date.parse(submission.submitted_at);

export async function listSyncFeedback(actingAs?: ActAs): Promise<SyncFeedbackList> {
  const path = "/v1/me/submissions?limit=200";
  const accountId = actingAs ? actingAdmin(actingAs) : undefined;
  let submissions = await (await feedbackRequest(actingAs ? withActAs(path, actingAs) : path, { accountId })).json() as ReviewSubmission[];
  // Older deployments ignore "as" on this route. Keep the previous lookup in that case.
  if (actingAs && submissions.some(submission => submission.submitter_id !== actingAs.id)) {
    const params = new URLSearchParams({ status: "all", q: actingAs.username, limit: "200" });
    submissions = await (await feedbackRequest(`/v1/submissions?${params}`, { accountId })).json() as ReviewSubmission[];
  }
  const owned = new Map<string, ReviewSubmission>();
  const items: SyncFeedbackItem[] = [];
  const otherSubmissions: ReviewSubmission[] | undefined = actingAs ? [] : undefined;
  for (const submission of submissions) {
    if (actingAs && submission.submitter_id !== actingAs.id) continue;
    owned.set(submission.id, submission);
    if (actingAs ? isSelfApprovedSubmission(submission) : submission.status === "pending") continue;

    if (otherSubmissions && !hasDecisionFeedback(submission)) {
      otherSubmissions.push(submission);
    } else {
      const label = reviewDecisionLabel(submission.status) ?? (actingAs ? "Reviewer note" : submission.status);
      items.push(feedbackItem(submission, label));
    }
  }
  return { items: items.sort(byFeedbackDate), otherSubmissions, owned };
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

// A self-approval should not appear as approval by another reviewer.
const feedbackStatus = (submission?: ReviewSubmission) =>
  submission && isSelfApprovedSubmission(submission) ? "other" : submission?.status;

export function isApprovalNotification(notification: LyssnaNotification, list?: SyncFeedbackList) {
  const id = notification.payload?.submission_id;
  return notification.kind === "submission.approved" && !!id &&
    (feedbackStatus(list?.owned.get(id)) ?? "approved") === "approved";
}

export function syncHistory(list: SyncFeedbackList, notifications: readonly LyssnaNotification[]) {
  const items = indexById(list.items);
  for (const notification of notifications) {
    if (!notification.kind.startsWith("submission.") || isReviewerNotification(notification)) continue;
    const id = notification.payload?.submission_id;
    if (!id) continue;
    const existing = items.get(id);
    const date = Date.parse(notification.created_at);
    if (existing && existing.date >= date) continue;
    const submission = list.owned.get(id);
    const status = feedbackStatus(submission);
    items.set(id, {
      id, title: submission?.song_title || notification.payload.song || "Submission",
      label: (status ? reviewDecisionLabel(status) : undefined)
        ?? existing?.label ?? notificationLabel(notification),
      date, section: sectionForStatus(status ?? notification.kind.slice("submission.".length)),
      songId: submission?.song_id ?? notification.payload.song_id,
    });
  }
  // A new comment on an older edit shouldn't replace the latest submission.
  const latest = new Map<string, SyncFeedbackItem>();
  const keepLatest = (item: SyncFeedbackItem) => {
    const submission = list.owned.get(item.id);
    if (submission?.status === "pending") return;
    const key = item.songId || `submission:${item.id}`;
    const previous = latest.get(key);
    const priorSubmission = previous && list.owned.get(previous.id);
    // Notification-only rows can predate the loaded submission history.
    if (priorSubmission && !submission) return;
    if (previous && (priorSubmission || !submission) &&
      submittedAt(priorSubmission, previous) >= submittedAt(submission, item)) return;
    latest.set(key, item);
  };
  items.forEach(keepLatest);
  // Don't build feedback rows for pending submissions. Use the last status for duplicate IDs.
  list.otherSubmissions?.forEach(submission => {
    if (list.owned.get(submission.id)?.status === "pending") return;
    const label = reviewDecisionLabel(submission.status) ?? (submission.status === "pending" ? "Waiting for review" : "Submission");
    keepLatest(feedbackItem(submission, label));
  });

  const feedback: SyncFeedbackItem[] = [];
  const otherSubmissions: SyncFeedbackItem[] = [];
  for (const row of Array.from(latest.values()).sort(byFeedbackDate)) {
    (items.has(row.id) ? feedback : otherSubmissions).push(row);
  }
  return { items: feedback, otherSubmissions };
}

export async function readSyncFeedback(id: string, actingAs?: ActAs) {
  const accountId = actingAs ? actingAdmin(actingAs) : (cachedLyssnaProfile() ?? await readLyssnaProfile())?.id;
  if (!accountId) throw new Error("Sign in to Lyssna in Settings to see feedback.");
  const path = submissionPath(id);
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

export async function replyToSyncFeedback(submission: ReviewSubmission, reply: string): Promise<ReviewComment> {
  const account = cachedLyssnaProfile() ?? await readLyssnaProfile();
  if (!account || account.id !== submission.submitter_id || readActAs()) {
    throw new Error("Sign in as the submitter to reply to this reviewer.");
  }
  return (await feedbackRequest(`${submissionPath(submission.id)}/comments`, { reply, accountId: account.id })).json();
}
