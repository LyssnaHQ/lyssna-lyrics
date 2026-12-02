import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, readLyssnaProfile } from "../lyssna-account";
import { readActAs, withActAs, type ActAs } from "../lyssna-act-as";
import { lyssnaRequest } from "../lyssna-api";
import type { LyssnaNotification } from "../lyssna-notifications";
import { isSelfApprovedSubmission, reviewDecisionLabel, type ReviewComment, type ReviewLink, type ReviewSubmission } from "./review-api";
import type { ReviewRevision } from "./review-editor";

export const syncFeedbackChanged = "lyssna-lyrics:sync-feedback-changed";

type FeedbackSection = "changes_requested" | "approved" | "other";
export type SyncFeedbackItem = { id: string; title: string; label: string; date: string; section: FeedbackSection; songId?: string };
export type SyncFeedbackList = { items: SyncFeedbackItem[]; otherSubmissions?: SyncFeedbackItem[]; owned: Map<string, ReviewSubmission> };
export type FeedbackReviewer = { username: string; avatar?: string };
type FeedbackEvent = {
  kind: string; comment_id?: string; actor_id?: string; actor_name?: string; avatar_url?: string; note?: string; at: string;
};

const idPath = (id: string) => `/v1/submissions/${encodeURIComponent(id)}`;

async function feedbackRequest(path: string, { accountId, ttml, reply }: { accountId?: string; ttml?: string; reply?: string } = {}) {
  const body = ttml !== undefined ? { ttml } : reply !== undefined ? { body: reply } : undefined;
  const response = await lyssnaAccountRequest(path, body, ttml === undefined ? undefined : "PUT", accountId);
  if (response?.ok) return response;
  if (!hasLyssnaSession() || response?.status === 401) throw new Error("Sign in to Lyssna in Settings to see feedback.");
  if (response?.status === 403) throw new Error("Sign in to Lyssna again from Settings to access feedback.");
  if (response?.status === 404) throw new Error("This submission is no longer available.");
  const problem = await response?.json().catch(() => undefined) as { error?: string; message?: string } | undefined;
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
const newestFirst = (a: SyncFeedbackItem, b: SyncFeedbackItem) => Date.parse(b.date) - Date.parse(a.date);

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
  const visible = submissions.filter(submission => !isSelfApprovedSubmission(submission));
  return {
    items: visible.filter(hasDecisionFeedback)
      .map(submission => feedbackItem(submission, reviewDecisionLabel(submission.status) ?? "Reviewer note")).sort(newestFirst),
    otherSubmissions: actingAs ? visible.filter(submission => !hasDecisionFeedback(submission)).map(submission =>
      feedbackItem(submission, reviewDecisionLabel(submission.status) ?? (submission.status === "pending" ? "Waiting for review" : "Submission"))) : undefined,
    owned: new Map(submissions.map(submission => [submission.id, submission])),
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
  if (!id || !notification.kind.startsWith("submission.") || isReviewerNotification(notification)) return "other";
  const submission = list?.owned.get(id);
  if (submission && isSelfApprovedSubmission(submission)) return "other";
  return sectionForStatus(submission?.status ?? notification.kind.slice("submission.".length));
}

export function mergeFeedbackNotifications(list: SyncFeedbackList, notifications: readonly LyssnaNotification[]) {
  const items = new Map(list.items.map(item => [item.id, item]));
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
  return [...items.values()].sort(newestFirst);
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
    const { events } = await response.json() as { events: FeedbackEvent[] };
    return events;
  };
  const note = submission.decision_note?.trim();
  // Changes requested stores the note on the submission and the reviewer on the timeline.
  const events = actingAs ? await timeline() : note && !submission.decided_by ? await timeline().catch(() => undefined) : undefined;
  const comments: ReviewComment[] = events ? events.flatMap(event => event.kind === "comment" && event.comment_id && event.note ? [{
    id: event.comment_id, author_id: event.actor_id ?? "", author_name: event.actor_name, body: event.note, created_at: event.at,
  }] : []) : await (await feedbackRequest(`${path}/comments`, { accountId })).json();
  const decision = note ? events?.findLast(event =>
    (event.kind === "changes_requested" || event.kind === "approved" || event.kind === "rejected") && event.note?.trim() === note) : undefined;
  return {
    submission, comments, reviewer: feedbackReviewer(decision?.actor_name, decision?.avatar_url),
    reviewerId: decision ? decision.actor_id : submission.decided_by,
  };
}

function feedbackReviewer(username: unknown, avatarUrl: unknown): FeedbackReviewer | undefined {
  if (typeof username !== "string" || !username.trim()) return;
  const avatar = typeof avatarUrl === "string" && avatarUrl.startsWith("https://") ? avatarUrl : undefined;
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

export async function resendSync({ id, revision, submitterId }: ReviewRevision, ttml: string) {
  const account = await readLyssnaProfile();
  const actingAs = readActAs();
  const accountId = actingAs ? actingAdmin(actingAs) : account?.id;
  if (!submitterId || !accountId || (actingAs?.id ?? accountId) !== submitterId) {
    throw new Error("Switch to the Lyssna account that submitted these lyrics. Your draft is still saved.");
  }
  return updateSync({ id, revision, submitterId }, ttml, { accountId, actingAs });
}

export async function resendTrackSync(links: ReviewLink[], ttml: string, accountId: string, actingAs?: ActAs) {
  const submitterId = actingAs?.id ?? accountId;
  const path = "/v1/me/submissions?limit=200";
  const submissions: ReviewSubmission[] = await (await feedbackRequest(actingAs ? withActAs(path, actingAs) : path, { accountId })).json();
  const candidates = submissions.filter(submission => submission.submitter_id === submitterId &&
    submission.status === "changes_requested" && canReviseSubmission(submission));
  const sameRecording = (other?: ReviewLink[] | null) => other?.some(link => links.some(candidate =>
    candidate.platform === link.platform && candidate.external_id === link.external_id));
  const matches = (await Promise.all(candidates.map(async submission => {
    if (sameRecording(submission.proposed_links)) return submission;
    const response = await lyssnaRequest(`/v1/songs/${encodeURIComponent(submission.song_id)}`, { revalidate: true });
    if (response?.status === 404) return;
    if (!response?.ok) throw new Error("Couldn’t match your draft to a submission. Open it from Sync feedback to resend it.");
    const song: { links?: ReviewLink[] } = await response.json();
    if (sameRecording(song.links)) return submission;
  }))).filter(submission => submission !== undefined);
  if (matches.length > 1) throw new Error("More than one submission matches this song. Open the right one from Sync feedback.");
  const [match] = matches;
  if (!match?.head_revision_id) return;
  return updateSync({ id: match.id, revision: match.head_revision_id, submitterId }, ttml, { accountId, actingAs, changesRequested: true });
}

async function updateSync({ id, revision, submitterId }: ReviewRevision, ttml: string,
  { accountId, actingAs, changesRequested }: { accountId: string; actingAs?: ActAs; changesRequested?: boolean }) {
  const path = idPath(id);
  const asAccount = (path: string) => actingAs ? withActAs(path, actingAs) : path;
  const head: ReviewSubmission = await (await feedbackRequest(asAccount(path), { accountId })).json();
  if (head.submitter_id !== submitterId || head.head_revision_id !== revision || !canReviseSubmission(head) ||
      (changesRequested && head.status !== "changes_requested")) {
    throw new Error("This submission changed. Reopen it from Sync feedback. Your draft is still saved.");
  }
  if (readActAs()?.id !== actingAs?.id) throw new Error("The acting account changed. Your draft is still saved.");
  const response = await feedbackRequest(asAccount(`${path}/ttml`), { ttml, accountId }).catch((error: unknown) => {
    if (error instanceof TypeError) throw new Error("Couldn’t confirm the update. Refresh Sync feedback before trying again.");
    throw error;
  });
  const result: ReviewSubmission = await response.json();
  window.dispatchEvent(new Event(syncFeedbackChanged));
  return { approved: false as const, message: `${result.song_title || head.song_title} is waiting for review on Lyssna.` };
}
