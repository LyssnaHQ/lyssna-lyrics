import type { ExportJob } from "./stored-export";

type File = { name: string; blob: Blob };
let opening: Promise<IDBDatabase> | undefined;

function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lyssna-export-recovery", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("jobs", { keyPath: "id" });
      request.result.createObjectStore("files");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function read<T>(store: string, query: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const request = query(db.transaction(store).objectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function write(stores: string[], apply: (tx: IDBTransaction) => void) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    apply(tx);
  });
}

export const pendingExports = () => read<ExportJob[]>("jobs", store => store.getAll());
export const saveExport = (job: ExportJob) => write(["jobs"], tx => tx.objectStore("jobs").put(job));
export const savedFile = (id: string, index: number) =>
  read<File | undefined>("files", store => store.get([id, index]));
export const saveFile = (id: string, index: number, file: File) =>
  write(["files"], tx => tx.objectStore("files").put(file, [id, index]));

export function forgetExport(id: string) {
  return write(["jobs", "files"], tx => {
    tx.objectStore("jobs").delete(id);
    tx.objectStore("files").delete(IDBKeyRange.bound([id, 0], [id, Infinity]));
  });
}
