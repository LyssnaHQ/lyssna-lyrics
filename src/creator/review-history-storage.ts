import { isString } from "../value-types";
import { databaseOpener, requestResult, transactionDone } from "../indexed-db";
import { readLocalJson, writeLocalJson } from "../local-storage";
import type { reviewHistory } from "./review-actions";

export type ReviewHistorySnapshot = Awaited<ReturnType<typeof reviewHistory>> & {
  refreshedAt?: number;
  checkedAt: Map<string, number>;
};

const storeName = "history";
const openDatabase = databaseOpener("lyssna-review", db => db.createObjectStore(storeName));

function activityKey(account: string) {
  return `lyssna-lyrics.review-activity.${account}`;
}

export function readReviewActivity(account?: string): Map<string, number> {
  if (account) try {
    const saved = readLocalJson(activityKey(account), []);
    if (Array.isArray(saved)) return new Map(saved.filter((entry: unknown): entry is [string, number] =>
      Array.isArray(entry) && isString(entry[0]) && Number.isFinite(entry[1])));
  } catch { /* Use the activity seen during this visit. */ }
  return new Map();
}

export function saveReviewActivity(account: string, activity: Map<string, number>) {
  try {
    const recent = [...activity].sort((a, b) => b[1] - a[1]).slice(0, 200);
    writeLocalJson(activityKey(account), recent);
  } catch { /* Keep the current ordering in memory. */ }
}

export async function readReviewHistory(account: string): Promise<ReviewHistorySnapshot | undefined> {
  const db = await openDatabase();
  return requestResult(db.transaction(storeName).objectStore(storeName).get(account));
}

export async function saveReviewHistory(account: string, history: ReviewHistorySnapshot) {
  const db = await openDatabase();
  const transaction = db.transaction(storeName, "readwrite");
  transaction.objectStore(storeName).put(history, account);
  await transactionDone(transaction);
}
