import { createChangeListeners } from "../change-listeners";
import { openReviews, type ReviewSubmission } from "./review-api";

// The toolbar and clipboard share one account's open submissions, including in-flight reads.
type Snapshot = {
  account: string;
  rows: ReviewSubmission[];
  fetched: number;
  sorted?: boolean;
};
let snapshot: Snapshot | undefined;
let request: { token: symbol; account: string; result: Promise<Snapshot> } | undefined;
const { subscribe: watchPendingReviews, notify } = createChangeListeners();
export { watchPendingReviews };

export function pendingReviewCount(account: string | undefined, ignored: ReadonlyMap<string, string>) {
  if (!snapshot || snapshot.account !== account) return 0;
  let count = 0;
  for (const row of snapshot.rows)
    if (row.status === "pending" && row.submitter_id !== account && !ignored.has(row.id)) count++;
  return count;
}

export function clearPendingReviews() {
  snapshot = undefined;
  request = undefined;
}

// The page merge below keeps one entry per ID, including across status changes.
export function withoutReview(rows: ReviewSubmission[], id: string) {
  const index = rows.findIndex(row => row.id === id);
  return index < 0 ? rows : rows.toSpliced(index, 1);
}

export function removePendingReview(account: string, id: string) {
  if (request?.account === account) request = undefined;
  if (snapshot?.account !== account) return;
  snapshot = { ...snapshot, rows: withoutReview(snapshot.rows, id), fetched: 0 };
  notify();
}

export async function refreshOpenReviews(account: string, maxAge: number): Promise<Snapshot> {
  if (request?.account === account) return request.result;
  if (snapshot?.account === account && Date.now() - snapshot.fetched < maxAge) return snapshot;
  const token = Symbol();
  const result = (async () => {
    const reviews = new Map<string, ReviewSubmission>();
    for (let offset = 0; ; offset += 200) {
      const page = await openReviews(account, offset, 200);
      if (request?.token !== token) throw new Error("Queue changed during refresh.");
      const previous = reviews.size;
      for (const item of page) reviews.set(item.id, item);
      if (page.length < 200 || previous === reviews.size) break;
    }
    const next = { account, rows: [...reviews.values()], fetched: Date.now() };
    snapshot = next;
    notify();
    return next;
  })();
  request = { token, account, result };
  try { return await result; }
  finally { if (request?.result === result) request = undefined; }
}

// The toolbar only needs a count. Sort once when the clipboard actually
// opens, parsing each priority timestamp once even across multiple pages.
export async function readOpenReviews(account: string, maxAge: number) {
  const current = await refreshOpenReviews(account, maxAge);
  if (current.sorted) return current.rows;
  current.rows = current.rows
    .map(item => ({ item, at: Date.parse(item.priority_at ?? item.submitted_at) }))
    .sort((a, b) => Number(b.item.priority) - Number(a.item.priority) ||
      a.at - b.at || a.item.id.localeCompare(b.item.id))
    .map(row => row.item);
  current.sorted = true;
  return current.rows;
}
