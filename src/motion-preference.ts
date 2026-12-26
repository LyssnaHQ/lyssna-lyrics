// MediaQueryList stays live. A pop-out can move to a different document.
const queries = new WeakMap<Document, MediaQueryList>();

export function motionPreference(view: Window = window) {
  const page = view.document;
  let query = queries.get(page);
  if (!query) {
    query = view.matchMedia("(prefers-reduced-motion: reduce)");
    queries.set(page, query);
  }
  return query;
}
