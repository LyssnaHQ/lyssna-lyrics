import { BlobReader, BlobWriter, ZipWriter } from "@zip.js/zip.js/lib/zip-core-native.js";
import { readStoredRecording } from "./captured-replay";

export type ExportRequest =
  | { action: "read"; key: string; duration?: number }
  | { action: "add"; path: string; blob: Blob; savedAt?: number }
  | { action: "finish" };

// One worker per export. Only Blob handles cross the boundary, never decoded PCM arrays.
function openArchive() {
  return new ZipWriter(new BlobWriter("application/zip"), { level: 0, useWebWorkers: false, zip64: true });
}
let archive: ReturnType<typeof openArchive> | undefined;

async function run(request: ExportRequest) {
  if (request.action === "read") return readStoredRecording(request.key, request.duration);
  archive ??= openArchive();
  if (request.action === "finish") return archive.close();
  await archive.add(request.path, new BlobReader(request.blob), {
    lastModDate: request.savedAt ? new Date(request.savedAt) : undefined,
  });
}

self.onmessage = ({ data }: MessageEvent<ExportRequest>) => {
  void run(data).then(value => self.postMessage({ value }), error => {
    self.postMessage({ error: error instanceof Error ? error.message : "Could not prepare the export." });
  });
};
