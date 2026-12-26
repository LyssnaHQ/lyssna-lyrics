import { readLocalJson, writeLocalJson } from "../local-storage";
import type { reviewHistory } from "./review-api";

export type ReviewHistorySnapshot = Awaited<ReturnType<typeof reviewHistory>> & {
  refreshedAt?: number;
  checkedAt: Map<string, number>;
};

const storeName = "history";
let database: Promise<IDBDatabase> | undefined;

function activityKey(account: string) {
  return `lyssna-lyrics.review-activity.${account}`;
}

export function readReviewActivity(account?: string): Map<string, number> {
  if (account) try {
    const saved = readLocalJson(activityKey(account), []);
    if (Array.isArray(saved)) return new Map(saved.filter((entry: unknown): entry is [string, number] =>
      Array.isArray(entry) && typeof entry[0] === "string" && Number.isFinite(entry[1])));
  } catch { /* Use the activity seen during this visit. */ }
  return new Map();
}

export function saveReviewActivity(account: string, activity: Map<string, number>) {
  try {
    const recent = [...activity].sort((a, b) => b[1] - a[1]).slice(0, 200);
    writeLocalJson(activityKey(account), recent);
  } catch { /* Keep the current ordering in memory. */ }
}

function openDatabase() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lyssna-review", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
    request.onerror = () => { database = undefined; reject(request.error); };
  });
}

export async function readReviewHistory(account: string): Promise<ReviewHistorySnapshot | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).get(account);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveReviewHistory(account: string, history: ReviewHistorySnapshot) {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(storeName, "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore(storeName).put(history, account);
  });
}
