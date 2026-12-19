export function cachedGuide<Guide extends { version: string }, Active extends { version: string; etag?: string }>(
  key: string, bootstrap: string, compile: (guide: Guide, etag?: string) => Active,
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
      active ??= compile(JSON.parse(bootstrap));
    }
    return active;
  }

  let wanted: string | undefined;
  let pending = false;
  let retryAt = 0;

  // Called only on API responses. Never schedule work from lyric rendering.
  function observe(version: string | null, request: (etag?: string) => Promise<Response | undefined>) {
    if (!version) return;
    wanted = version;
    if (pending || Date.now() < retryAt || get().version === version) return;
    pending = true;
    void request(get().etag).then(async response => {
      if (!response?.ok) return; // Includes 304. Keep the last usable guide.
      const guide: Guide = await response.json();
      if (wanted !== version && guide.version !== wanted) return;
      const etag = response.headers.get("ETag") ?? undefined;
      active = compile(guide, etag);
      try { localStorage.setItem(key, JSON.stringify({ guide, etag })); } catch { /* Session only. */ }
    }).catch(() => {}).finally(() => {
      pending = false;
      retryAt = get().version === wanted ? 0 : Date.now() + 60_000;
      if (wanted && wanted !== version && wanted !== get().version) {
        retryAt = 0;
        observe(wanted, request);
      }
    });
  }
  return { get, observe };
}
