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

// Stable fallbacks for useSyncExternalStore when a view has no active store.
export const noSnapshot = () => undefined;
export const noSubscription = () => noSnapshot;
