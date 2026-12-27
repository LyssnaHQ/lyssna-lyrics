import { tryReadLocal } from "../local-storage";
import { downloadStoredFile } from "../download";
import { startScriptWorker } from "../inline-assets";
import workerSource from "./recording-export-worker.js?inline-script";
import type { RecordingMetadata } from "./recording-metadata";
import { id3Tag, tagWav } from "./recording-tags";

export const recordingExportKey = "lyssna.ttml-recording-export";
const recordingFormats = { flac: "FLAC", wav: "WAV", mp3: "MP3", ogg: "Ogg Vorbis" } as const;
export type RecordingFormat = keyof typeof recordingFormats;
export const recordingFormatOptions = Object.entries(recordingFormats) as [RecordingFormat, string][];
const mediaTypes = { flac: "audio/flac", mp3: "audio/mpeg", ogg: "audio/ogg" } as const;

export function recordingExportEnabled() {
  return tryReadLocal(recordingExportKey) === "1";
}

function encode(wav: Blob, format: Exclude<RecordingFormat, "wav">, metadata: RecordingMetadata) {
  return new Promise<Blob>((resolve, reject) => {
    const worker = startScriptWorker(workerSource);
    const timeout = window.setTimeout(() => finish(), 60_000);
    function finish(data?: Uint8Array<ArrayBuffer> | null) {
      window.clearTimeout(timeout);
      worker.terminate();
      if (data?.length) resolve(new Blob(format === "mp3" ? [id3Tag(metadata), data] : [data], { type: mediaTypes[format] }));
      else reject(new Error(`Couldn’t encode the recording as ${recordingFormats[format]}.`));
    }
    worker.onmessage = ({ data }: MessageEvent<Uint8Array<ArrayBuffer> | null>) => finish(data);
    worker.onerror = () => finish();
    worker.postMessage({ wav, format, ...(format !== "mp3" && metadata) });
  });
}

export async function encodeRecording(wav: Blob, format: RecordingFormat, metadata: RecordingMetadata) {
  return format === "wav" ? tagWav(wav, metadata) : encode(wav, format, metadata);
}

export async function downloadRecording(wav: Blob, name: string, format: RecordingFormat, metadata: RecordingMetadata) {
  const blob = await encodeRecording(wav, format, metadata);
  downloadStoredFile(blob, name, format);
}
