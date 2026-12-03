const storeName = "recaps";
const lifetimeMs = 45 * 24 * 60 * 60 * 1000;

type SavedRecap = { account: string; expiresAt: number; raw: string };
let database: Promise<IDBDatabase> | undefined;

function openCache() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lyssna-wrapped", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(storeName, { keyPath: "account" });
      store.createIndex("expiry", "expiresAt");
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
    request.onerror = () => { database = undefined; reject(request.error); };
  });
}

function complete(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function readStoredWrapped(account: string) {
  const db = await openCache();
  const transaction = db.transaction(storeName, "readwrite");
  const done = complete(transaction);
  const store = transaction.objectStore(storeName);
  const now = Date.now();
  const expired = store.index("expiry").openKeyCursor(IDBKeyRange.upperBound(now));
  expired.onsuccess = () => {
    const cursor = expired.result;
    if (!cursor) return;
    store.delete(cursor.primaryKey);
    cursor.continue();
  };
  const request = store.get(account);
  await done;
  const entry = request.result as SavedRecap | undefined;
  return entry && entry.expiresAt > now && typeof entry.raw === "string" ? entry.raw : undefined;
}

export async function saveStoredWrapped(account: string, raw: string) {
  const db = await openCache();
  const transaction = db.transaction(storeName, "readwrite");
  const done = complete(transaction);
  transaction.objectStore(storeName).put({ account, raw, expiresAt: Date.now() + lifetimeMs } satisfies SavedRecap);
  await done;
}

export async function deleteStoredWrapped(account: string) {
  const db = await openCache();
  const transaction = db.transaction(storeName, "readwrite");
  const done = complete(transaction);
  transaction.objectStore(storeName).delete(account);
  await done;
}
