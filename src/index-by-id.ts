/** Keep the first position of each ID and its most recent value. */
export function indexById<T extends { id: string }>(...pages: (readonly T[])[]) {
  const index = new Map<string, T>();
  for (const page of pages) {
    for (const item of page) index.set(item.id, item);
  }
  return index;
}
