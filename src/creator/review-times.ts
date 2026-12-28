import type { ReviewSubmission } from "./review-api";

// Review snapshots are replaced together with their timestamps. Share the
// parsed values between history sorting, activity badges and relative times.
type ReviewTimes = { submitted: number; reviewed: number; activity: number };
const parsedTimes = new WeakMap<ReviewSubmission, ReviewTimes>();

export function reviewTimes(submission: ReviewSubmission) {
  let times = parsedTimes.get(submission);
  if (!times) {
    const submitted = Date.parse(submission.submitted_at);
    times = {
      submitted,
      reviewed: submission.decided_at == null ? submitted : Date.parse(submission.decided_at),
      activity: submission.last_activity_at ? Date.parse(submission.last_activity_at) || 0 : 0,
    };
    parsedTimes.set(submission, times);
  }
  return times;
}

export const activityTime = (submission: ReviewSubmission, activity: Map<string, number>, times = reviewTimes(submission)) =>
  submission.status === "changes_requested"
    ? Math.max(times.activity, activity.get(submission.id) ?? 0)
    : 0;

// Already ordered rows can be displayed directly. Only build an index for mixed dates.
export function newestReviews(rows: ReviewSubmission[], activity?: Map<string, number>) {
  let ordered = true;
  let last = Infinity;
  const dates = new Array<number>(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const times = reviewTimes(row);
    const at = activity ? Math.max(times.reviewed, activityTime(row, activity, times)) : times.reviewed;
    // Invalid dates still need a stable sort.
    if (!(at <= last)) ordered = false;
    last = at;
    dates[i] = at;
  }
  if (ordered) return rows;
  return dates.map((_, i) => i).sort((a, b) => dates[b] - dates[a]).map(i => rows[i]);
}
