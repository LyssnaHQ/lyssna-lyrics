import { openReviews, type ReviewSubmission } from "./review-api";

// The toolbar and clipboard share one account's open submissions, including in-flight reads.
type Snapshot = { account: string; rows: ReviewSubmission[]; fetched: number };
let snapshot: Snapshot | undefined;
let request: { token: symbol; account: string; result: Promise<ReviewSubmission[]> } | undefined;
const listeners = new Set<() => void>();

export function watchPendingReviews(update: () => void) {
  listeners.add(update);
  return () => listeners.delete(update);
}

export function pendingSnapshot(account?: string) {
  return snapshot?.account === account ? snapshot?.rows.filter(row => row.status === "pending") : undefined;
}

export function clearPendingReviews() {
  snapshot = undefined;
  request = undefined;
}

export function removePendingReview(account: string, id: string) {
  if (request?.account === account) request = undefined;
  if (snapshot?.account !== account) return;
  snapshot = { account, rows: snapshot.rows.filter(row => row.id !== id), fetched: 0 };
  listeners.forEach(update => update());
}

export async function readOpenReviews(account: string, maxAge: number) {
  if (request?.account === account) return request.result;
  if (snapshot?.account === account && Date.now() - snapshot.fetched < maxAge) return snapshot.rows;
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
    const rows = [...reviews.values()].sort((a, b) =>
      Number(b.priority) - Number(a.priority) ||
      Date.parse(a.priority_at ?? a.submitted_at) - Date.parse(b.priority_at ?? b.submitted_at) || a.id.localeCompare(b.id));
    snapshot = { account, rows, fetched: Date.now() };
    listeners.forEach(update => update());
    return rows;
  })();
  request = { token, account, result };
  try { return await result; }
  finally { if (request?.result === result) request = undefined; }
}
