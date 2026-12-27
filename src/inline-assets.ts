import { expandWords } from "./expand-words";

/** Decode embedded gzip data without fetching a data URL under Spotify's CSP. */
export function inflate(base64: string): Response {
  return decompress(decodeBase64(base64));
}

export async function unpackText(base64: string) {
  return expandWords(new Uint8Array(await inflate(base64).arrayBuffer()));
}

export function decodeBase64(base64: string) {
  // Spotify versions on older Chromium builds still need the atob fallback.
  const { fromBase64 } = Uint8Array as Uint8ArrayConstructor & {
    fromBase64?: (input: string) => Uint8Array<ArrayBuffer>;
  };
  if (fromBase64) return fromBase64(base64);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Feed compressed buffers directly to one stream. The caller keeps
// ownership of the source bytes and we avoid an intermediate Blob copy.
export function decompress(...parts: BufferSource[]): Response {
  const input = new ReadableStream<BufferSource>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
  return new Response(input.pipeThrough(new DecompressionStream("gzip")));
}

/** Import a standalone module from the bundle or a verified optional asset. */
export async function importModule<T>(source: BlobPart, suffix = ""): Promise<T> {
  const blob = new Blob([source, suffix], { type: "text/javascript" });
  const url = URL.createObjectURL(blob);
  try {
    return await import(/* @vite-ignore */ url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function createEmbeddedWorker(packed: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const blob = await inflate(packed).blob();
  signal.throwIfAborted();
  try {
    return blobWorker(blob, "module");
  } catch {
    const text = await blob.text();
    signal.throwIfAborted();
    return dataWorker(text, "module");
  }
}

export function startScriptWorker(source: string, type: WorkerType = "module") {
  try {
    return blobWorker(source, type);
  } catch {
    return dataWorker(source, type);
  }
}

function blobWorker(source: BlobPart, type: WorkerType) {
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  try {
    return new Worker(url, { type });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Some extension hosts accept data workers but disable blob workers.
function dataWorker(source: string, type: WorkerType) {
  return new Worker("data:text/javascript;charset=utf-8," + encodeURIComponent(source), { type });
}
