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
