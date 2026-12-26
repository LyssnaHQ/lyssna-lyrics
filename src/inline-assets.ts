/** Decode embedded gzip data without fetching a data URL under Spotify's CSP. */
export function inflate(base64: string): Response {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return decompress(bytes);
}

export function decompress(bytes: BlobPart): Response {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream);
}

/** Import a standalone module from the bundle or a verified optional asset. */
export async function importModule<T>(source: Response): Promise<T> {
  const blob = new Blob([await source.arrayBuffer()], { type: "text/javascript" });
  const url = URL.createObjectURL(blob);
  try {
    return await import(/* @vite-ignore */ url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function createEmbeddedWorker(packed: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const bytes = await inflate(packed).arrayBuffer();
  signal.throwIfAborted();
  const url = URL.createObjectURL(new Blob([bytes], { type: "text/javascript" }));
  try {
    return new Worker(url, { type: "module" });
  } catch {
    // Some extension hosts accept data workers but disable blob workers.
    return new Worker("data:text/javascript;charset=utf-8," + encodeURIComponent(new TextDecoder().decode(bytes)),
      { type: "module" });
  } finally {
    URL.revokeObjectURL(url);
  }
}
