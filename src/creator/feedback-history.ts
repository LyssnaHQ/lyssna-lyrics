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

type FeedbackSection = "to_review" | "changes_requested" | "approved" | "other";
export type SyncFeedbackItem = { id: string; title: string; label: string; date: string; section: FeedbackSection; songId?: string };
export type SyncFeedbackList = { items: SyncFeedbackItem[]; otherSubmissions?: SyncFeedbackItem[]; owned: Map<string, ReviewSubmission> };
export type FeedbackReviewer = { username: string; avatar?: string };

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
