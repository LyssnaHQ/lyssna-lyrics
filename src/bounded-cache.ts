// Map and Set iterate in insertion order. Callers that refresh an entry's
// age explicitly delete the old key before writing it again.
export function trimCache<K>(cache: Map<K, unknown> | Set<K>, limit: number) {
  while (cache.size && cache.size > limit) cache.delete(cache.keys().next().value!);
}

export function setBounded<K, V>(cache: Map<K, V>, key: K, value: V, limit: number) {
  cache.set(key, value);
  // A single write can exceed the cap by at most one.
  if (cache.size > limit) cache.delete(cache.keys().next().value!);
  return value;
}

// A request can finish after its key has been evicted and reused.
export function deleteIfCurrent<K, V>(cache: Pick<Map<K, V>, "get" | "delete">, key: K, expected: V) {
  if (cache.get(key) === expected) cache.delete(key);
}

// Each cache has one timer. Its callback scans only the entries still held
// by the cache and returns the next deadline, or Infinity when idle.
export function createExpiryTimer(sweep: (now: number) => number, maxDelay = 2_147_483_647) {
  let timer: number | undefined;
  let deadline = Infinity;

  function clear() {
    if (deadline < Infinity) window.clearTimeout(timer);
    deadline = Infinity;
  }

  function run() {
    deadline = Infinity;
    schedule(sweep(Date.now()));
  }

  function schedule(at: number) {
    if (at >= deadline) return;
    clear();
    deadline = at;
    timer = window.setTimeout(run, Math.min(maxDelay, Math.max(0, at - Date.now())));
  }

  return { schedule, clear };
}

export function expireEntries<K>(cache: Map<K, { expires: number }>, now: number) {
  let next = Infinity;
  for (const [key, entry] of cache) {
    if (entry.expires <= now) cache.delete(key);
    else next = Math.min(next, entry.expires);
  }
  return next;
}
