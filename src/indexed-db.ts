// Each store owns its schema. Share the pending open, and reconnect after
// a failed request, a forced close or a version change in another window.
export function databaseOpener(name: string, initialize: (db: IDBDatabase) => void, failure?: string) {
  let opening: Promise<IDBDatabase> | undefined;
  return () => {
    if (opening) return opening;
    const reset = () => { if (opening === attempt) opening = undefined; };
    const attempt = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => initialize(request.result);
      request.onerror = () => reject(failure ? new Error(failure) : request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onclose = reset;
        db.onversionchange = () => { db.close(); reset(); };
        resolve(db);
      };
    });
    attempt.catch(reset);
    return opening = attempt;
  };
}

export function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}
