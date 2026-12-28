import { createExpiryTimer, setBounded } from "./bounded-cache";

type Requests = Map<string, { expires: number }>;
let active: { caches: Set<Requests>; expiry: ReturnType<typeof createExpiryTimer> } | undefined;

// Wait until a cache is completely stale. One timer serves every request
// cache, so active playback need not wake up for each expired song.
export function startRequestExpiry() {
  const caches = new Set<Requests>();
  const expiry = createExpiryTimer(now => {
    let next = Infinity;
    for (const cache of caches) {
      let last = 0;
      for (const entry of cache.values()) last = Math.max(last, entry.expires);
      if (last <= now) {
        cache.clear();
        caches.delete(cache);
      } else {
        next = Math.min(next, last);
      }
    }
    return next;
  });
  active = { caches, expiry };
  return () => {
    active = undefined;
    expiry.clear();
    for (const cache of caches) cache.clear();
    caches.clear();
  };
}

// Coalesce pending reads. Start the freshness window on completion and
// return the request itself so consumers never wait on bookkeeping.
export function createRequestCache<T>(limit: number, minutes: (result: T) => number) {
  const entries = new Map<string, { expires: number; value: Promise<T> }>();

  function get(key: string) {
    const entry = entries.get(key);
    if (entry && entry.expires > Date.now()) return entry.value;
  }

  function set(key: string, value: Promise<T>) {
    const entry = setBounded(entries, key, { expires: Infinity, value }, limit);
    active?.caches.add(entries);
    const finish = (ttl: number) => {
      if (entries.get(key) !== entry) return;
      entry.expires = Date.now() + ttl * 60_000;
      active?.expiry.schedule(entry.expires);
    };
    void value.then(result => finish(minutes(result)), () => finish(0));
    return value;
  }

  return { get, set, clear: () => entries.clear() };
}
