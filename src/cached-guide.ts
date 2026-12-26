import { writeLocalJson } from "./local-storage";
export function cachedGuide<Guide extends { version: string }, Active extends { version: string; etag?: string }>(
  key: string, fallback: () => Active, compile: (guide: Guide, etag?: string) => Active,
) {
  let active: Active | undefined;
  function get() {
    if (!active) {
      try {
        const saved = localStorage.getItem(key);
        if (saved) {
          const { guide, etag } = JSON.parse(saved);
          active = compile(guide, etag);
        }
      } catch { /* Storage unavailable or incompatible. */ }
      active ??= fallback();
    }
    return active;
  }

  let wanted: string | undefined;
  let pending = false;
  let retryAt = 0;

  const listeners = new Set<() => void>();
  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  // An empty version requests the initial download. Cached guides wait
  // for an API version change before fetching again.
  function observe(version: string, request: (etag?: string) => Promise<Response | undefined>) {
    if (!version && (pending || get().version)) return;
    wanted = version;
    if (pending || Date.now() < retryAt || (version && get().version === version)) return;
    pending = true;
    void request(get().etag).then(async response => {
      if (!response?.ok) return; // Includes 304. Keep the last usable guide.
      const guide: Guide = await response.json();
      if (wanted !== version && guide.version !== wanted) return;
      const etag = response.headers.get("ETag") ?? undefined;
      active = compile(guide, etag);
      listeners.forEach(listener => listener());
      try { writeLocalJson(key, { guide, etag }); } catch { /* Session only. */ }
    }).catch(() => {}).finally(() => {
      pending = false;
      retryAt = get().version && (!wanted || get().version === wanted) ? 0 : Date.now() + 60_000;
      if (wanted && wanted !== version && wanted !== get().version) {
        retryAt = 0;
        observe(wanted, request);
      }
    });
  }
  return { get, observe, subscribe };
}
