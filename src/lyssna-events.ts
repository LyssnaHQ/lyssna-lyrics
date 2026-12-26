import { lyssnaAccountStream } from "./lyssna-account";

const pause = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  if (signal.aborted) return resolve();
  const done = () => {
    signal.removeEventListener("abort", done);
    window.clearTimeout(timer);
    resolve();
  };
  const timer = window.setTimeout(done, ms);
  signal.addEventListener("abort", done, { once: true });
});

async function readEvents(body: ReadableStream<Uint8Array>, on: (event: string, data: unknown) => void, signal: AbortSignal) {
  const reader = body.getReader();
  const decoder = new TextDecoder();

  let pending = "";
  let event = "";
  let data = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done || signal.aborted) return;
      // Scan only the new bytes. A long line can span many network chunks.
      const chunk = decoder.decode(value, { stream: true });
      let start = 0;
      let end: number;
      while ((end = chunk.indexOf("\n", start)) >= 0) {
        const raw = pending + chunk.slice(start, end);
        pending = "";
        start = end + 1;
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        if (!line) {
          if (event) {
            try { on(event, JSON.parse(data)); }
            catch { /* a malformed event is skipped */ }
          }
          event = data = "";
        } else if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += (data ? "\n" : "") + line.slice(5).trimStart();
      }
      pending += chunk.slice(start);
    }
  } finally {
    reader.releaseLock();
  }
}

/** Follows an account event stream, reconnecting when it ends, until the returned function is called. */
export function watchLyssnaEvents(path: string, on: (event: string, data: unknown) => void, connected?: () => void) {
  const abort = new AbortController();
  void (async () => {
    let retry = 3_000;
    while (!abort.signal.aborted) {
      let wait = retry;
      retry = Math.min(retry * 2, 60_000);
      try {
        const response = await lyssnaAccountStream(path, abort.signal);
        if (abort.signal.aborted) return;
        if (!response || [401, 403, 404].includes(response.status)) wait = 60_000;
        else if (response.ok && response.body) {
          connected?.();
          wait = retry = 3_000;
          await readEvents(response.body, on, abort.signal);
        } else wait = Math.max(wait, Number(response.headers.get("Retry-After")) * 1_000 || 0);
      } catch { /* dropped: reconnect below */ }
      await pause(wait, abort.signal);
    }
  })();
  return () => abort.abort();
}
