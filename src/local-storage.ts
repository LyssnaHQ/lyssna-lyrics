// Storage access, malformed JSON and quota errors propagate to the caller.
// A missing key uses the fallback. An explicit JSON null stays null.
export function readLocalJson(key: string, fallback: unknown = null) {
  const raw = localStorage.getItem(key);
  return raw === null ? fallback : JSON.parse(raw);
}

export function writeLocalJson(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}
