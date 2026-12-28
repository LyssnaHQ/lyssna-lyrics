import type { ReviewComment, ReviewSubmission, ReviewTimelineEvent } from "./review-api";

const decisionLabels = new Map([
  ["approved", "Approved"],
  ["rejected", "Rejected"],
  ["changes_requested", "Changes requested"],
  ["reverted", "Reverted"],
]);

export const reviewDecisionLabel = (status: string) => decisionLabels.get(status);

export const isSelfApprovedSubmission = (submission: ReviewSubmission) =>
  submission.status === "approved" && submission.decided_by === submission.submitter_id;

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

export const isReviewerActivity = (event: ReviewTimelineEvent) =>
  event.kind === "comment" || event.kind === "edited" || isReviewDecision(event);
