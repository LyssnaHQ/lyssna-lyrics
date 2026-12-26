/** Synchronous change notifications for stores with a separate snapshot.
 * Keep the same subscription function for the lifetime of each store. */
export function createChangeListeners() {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    notify() {
      for (const listener of listeners) listener();
    },
    clear() {
      listeners.clear();
    },
  };
}
