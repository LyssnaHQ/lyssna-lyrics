// Resolve the current window's storage on each call. Access itself can throw.
export const readLocal = (key: string) => localStorage.getItem(key);
export const writeLocal = (key: string, value: string) => localStorage.setItem(key, value);
export const removeLocal = (key: string) => localStorage.removeItem(key);

// Storage access, malformed JSON and quota errors propagate to the caller.
// A missing key uses the fallback. An explicit JSON null stays null.
export function readLocalJson(key: string, fallback: unknown = null) {
  const raw = readLocal(key);
  return raw === null ? fallback : JSON.parse(raw);
}

export function writeLocalJson(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}

// Keep only the latest parse while it is useful. Callers must read storage
// every time, treat the result as immutable and tolerate a cache miss after GC.
export function cachedParser<Raw extends string | null, T>(parse: (raw: Raw) => T) {
  let last: WeakRef<{ raw: Raw; value: T }> | undefined;
  return (raw: Raw) => {
    const cached = last?.deref();
    if (cached && raw === cached.raw) return cached.value;
    const value = parse(raw);
    last = new WeakRef({ raw, value });
    return value;
  };
}

// Optional preferences and drafts can stay in memory when storage fails.
export function tryReadLocal(key: string) {
  try { return readLocal(key); }
  catch { return null; }
}

export function tryWriteLocal(key: string, value: string | null, changed?: () => void) {
  try {
    if (value === null) removeLocal(key);
    else writeLocal(key, value);
    changed?.();
    return true;
  } catch {
    return false;
  }
}

// Local writes dispatch the named event. Other windows receive a storage
// event, whose key is null when the entire store is cleared.
export function subscribeLocal(key: string, changed: string) {
  return (update: () => void) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) update();
    };
    window.addEventListener(changed, update);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(changed, update);
      window.removeEventListener("storage", onStorage);
    };
  };
}
