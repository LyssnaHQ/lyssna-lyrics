const marketplaceDatabase = "spicetify-marketplace";

export async function marketplaceIndex(view: Window, key: string) {
  const factory = view.indexedDB;
  if (!(await factory?.databases?.())?.some(db => db.name === marketplaceDatabase)) return;
  return new Promise<unknown>(resolve => {
    const open = factory.open(marketplaceDatabase);
    open.onupgradeneeded = () => open.transaction?.abort();
    open.onerror = open.onblocked = () => resolve(undefined);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const request = db.transaction("settings", "readonly").objectStore("settings").get(key);
        request.onsuccess = () => { db.close(); resolve(request.result?.value); };
        request.onerror = () => { db.close(); resolve(undefined); };
      } catch { db.close(); resolve(undefined); }
    };
  });
}
