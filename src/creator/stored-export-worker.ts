import { StoredZip } from "./stored-zip";
import { readStoredRecording } from "./captured-replay";

export type ExportRequest =
  | { action: "read"; key: string; duration?: number }
  | { action: "add"; path: string; blob: Blob; savedAt?: number }
  | { action: "finish" };

// One worker per export. Only Blob handles cross the boundary, never decoded PCM arrays.
const archive = new StoredZip();

async function run(request: ExportRequest) {
  if (request.action === "read") return readStoredRecording(request.key, request.duration);
  if (request.action === "finish") return archive.close();
  await archive.add(request.path, request.blob, request.savedAt);
}

self.onmessage = ({ data }: MessageEvent<ExportRequest>) => {
  void run(data).then(value => self.postMessage({ value }), error => {
    self.postMessage({ error: error instanceof Error ? error.message : "Could not prepare the export." });
  });
};
