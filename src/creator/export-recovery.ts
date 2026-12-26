import { databaseOpener, requestResult, transactionDone } from "../indexed-db";
import type { ExportJob } from "./stored-export";

type File = { name: string; blob: Blob };
const database = databaseOpener("lyssna-export-recovery", db => {
  db.createObjectStore("jobs", { keyPath: "id" });
  db.createObjectStore("files");
});

async function read<T>(store: string, query: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  return requestResult(query(db.transaction(store).objectStore(store)));
}

async function write(stores: string[], apply: (tx: IDBTransaction) => void) {
  const db = await database();
  const tx = db.transaction(stores, "readwrite");
  apply(tx);
  await transactionDone(tx);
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
