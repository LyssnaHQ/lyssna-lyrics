import { assistRequest } from "../assist-request";
import { hasLyssnaSession } from "../lyssna-account";
import { consumeProblem, lyssnaResponseError } from "../lyssna-api";

export interface ReviewLink {
  platform: string;
  external_id: string;
}

export interface LockHolder {
  id: string;
  username: string;
  avatar_url?: string;
}

/** The reviewer working on an open submission. */
export interface ReviewLock {
  submission_id: string;
  user: LockHolder;
  taken_at: string;
  expires_at: string;
}

export interface ReviewLockState {
  lock: ReviewLock | null;
  ours: boolean;
  can_take_over: boolean;
}

export interface ReviewSubmission {
  id: string;
  song_id: string;
  song_title: string;
  kind: "new" | "edit";
  instrumental?: boolean;
  base_revision_id?: string;
  head_revision_id?: string;
  submitter_id: string;
  submitter_name?: string;
  submitter_tier: number;
  status: string;
  proposed_links: ReviewLink[];
  major_rewrite: boolean;
  light_review: boolean;
  priority: boolean;
  priority_at?: string;
  queue_position?: number;
  submitted_at: string;
  decided_by?: string;
  decided_at?: string;
  last_activity_at?: string;
  decision_note?: string;
  quality_grade?: number;
  head_score: number;
  head_votes: number;
  client?: { kind: "web" | "app" | "unknown"; name?: string; first_party: boolean };
  review_lock?: ReviewLock;
}

export interface ReviewComment {
  id: string;
  author_id: string;
  author_name?: string;
  avatar_url?: string | null;
  body: string;
  created_at: string;
}

export type ReviewTimelineEvent = {
  revision_id?: string; version?: number; restored_version?: number; restored_lines?: number;
  kind: string; comment_id?: string; actor_id?: string; actor_name?: string; avatar_url?: string; note?: string; at: string;
};

export function timelineComments(events: ReviewTimelineEvent[]): ReviewComment[] {
  const comments: ReviewComment[] = [];
  for (const event of events) {
    if (event.kind !== "comment" || !event.comment_id || !event.note) continue;
    comments.push({
      id: event.comment_id, author_id: event.actor_id ?? "", author_name: event.actor_name,
      avatar_url: event.avatar_url ?? null, body: event.note, created_at: event.at,
    });
  }
  return comments;
}

export const isReviewDecision = (event: ReviewTimelineEvent) =>
  event.kind === "changes_requested" || event.kind === "approved" || event.kind === "rejected";

export async function requestReview(path: string, body?: object, accountId?: string, method?: "DELETE" | "PUT") {
  const response = await assistRequest(path, body, method, accountId, true);
  if (response?.ok) return response;
  const problem = await consumeProblem(response);
  if (!hasLyssnaSession() || response?.status === 401) {
    throw new Error("Open Account beside the Lyssna Settings search and sign in to review lyrics.");
  }
  if (problem?.error === "insufficient_scope") {
    throw new Error("Open Account beside the Lyssna Settings search and choose Connect staff access to use the review queue.");
  }
  if (problem?.error === "takeover_banned") throw new Error("An admin has barred your account from taking over reviews.");
  if (problem?.error === "format_check_failed") throw new Error("Open Check formatting in TTML Creator to resolve or dispute the flagged lyrics before approval.");
  if (response?.status === 403 && (!problem?.error || problem.error === "forbidden")) {
    throw new Error("Your Lyssna account can’t review this submission (HTTP 403).");
  }
  if (response && (response.status === 429 || response.status >= 500 || response.status === 403)) {
    throw await lyssnaResponseError(response, "complete the review request", problem?.error);
  }
  throw new Error(problem?.message || "Lyssna is temporarily unavailable. Try again later.");
}

export const getReview = async <T>(path: string, accountId?: string): Promise<T> => (await requestReview(path, undefined, accountId)).json();
export const submissionPath = (id: string) => `/v1/submissions/${encodeURIComponent(id)}`;

export const openReviews = (accountId: string, offset: number, limit: number) =>
  getReview<ReviewSubmission[]>(`/v1/submissions?status=open&limit=${limit}&offset=${offset}`, accountId);

const decisionLabels = new Map([
  ["approved", "Approved"],
  ["rejected", "Rejected"],
  ["changes_requested", "Changes requested"],
  ["reverted", "Reverted"],
]);

export const reviewDecisionLabel = (status: string) => decisionLabels.get(status);

export const isSelfApprovedSubmission = (submission: ReviewSubmission) =>
  submission.status === "approved" && submission.decided_by === submission.submitter_id;

export const reviewSubmission = (id: string, accountId?: string) =>
  getReview<ReviewSubmission>(submissionPath(id), accountId);

export const revisionTtml = async (id: string) =>
  (await requestReview(`/v1/revisions/${encodeURIComponent(id)}/ttml`)).text();
export const reviewApproved = "lyssna:review-approved";
export const REVIEWER_ROLES = ["reviewer", "moderator", "admin"];
export const canReview = (role?: string | null) =>
  !!role && REVIEWER_ROLES.includes(role);
