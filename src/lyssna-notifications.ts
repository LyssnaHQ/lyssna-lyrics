import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { lyssnaInstallReady } from "./lyssna-api";
import { readActAs } from "./lyssna-act-as";

export type LyssnaNotification = {
  id: string;
  kind: string;
  payload: { submission_id?: string; song_id?: string; song?: string; name?: string };
  read: boolean;
  created_at: string;
};

const empty: readonly LyssnaNotification[] = [];
const refreshInterval = 5 * 60_000;
const minimumRefreshAge = 30_000;

export function startLyssnaNotifications() {
  let entries = empty;
  let accountId = cachedLyssnaProfile()?.id;
  let changedAt = 0;
  let generation = 0;
  let disposed = false;
  let inFlight: Promise<void> | undefined;
  const listeners = new Set<() => void>();

  const publish = (next: readonly LyssnaNotification[]) => {
    if (entries === next) return;
    entries = next;
    listeners.forEach(listener => listener());
  };

  async function refresh(force = false) {
    if (disposed || !hasLyssnaSession()) return;
    if (inFlight) return inFlight;
    if (!force && Date.now() - changedAt < minimumRefreshAge) return;
    const current = generation;
    const request = (async () => {
      const account = cachedLyssnaProfile() ?? await readLyssnaProfile();
      if (current !== generation) return;
      if (!account?.id) throw new Error("Couldn’t identify the Lyssna account for notifications.");
      accountId = account.id;
      const response = await lyssnaAccountRequest("/v1/me/notifications?limit=200", undefined, undefined, accountId);
      if (current !== generation) return;
      if (!response?.ok) throw new Error("Couldn’t load Lyssna notifications. Try again.");
      const next: unknown = await response.json();
      if (!Array.isArray(next)) throw new Error("Lyssna returned an invalid notification list.");
      if (current !== generation) return;
      changedAt = Date.now();
      publish(next as LyssnaNotification[]);
    })();
    inFlight = request;
    try { await request; }
    finally { if (inFlight === request) inFlight = undefined; }
  }

  async function acknowledge(ids: readonly string[]) {
    const owner = accountId;
    if (disposed || !owner || readActAs() || cachedLyssnaProfile()?.id !== owner) return;
    const selected = new Set(ids);
    const unread = entries.filter(entry => !entry.read && selected.has(entry.id)).map(entry => entry.id);
    // The API interprets an empty list as marking the entire account read.
    if (!unread.length) return;
    const response = await lyssnaAccountRequest("/v1/me/notifications/read", { ids: unread }, undefined, owner);
    if (!response?.ok) throw new Error("Couldn’t acknowledge the notifications. Try again.");
    if (disposed || accountId !== owner || cachedLyssnaProfile()?.id !== owner) return;
    generation++;
    inFlight = undefined;
    changedAt = Date.now();
    publish(entries.map(entry => selected.has(entry.id) ? { ...entry, read: true } : entry));
  }

  const refreshVisible = () => { if (!document.hidden) void refresh().catch(() => {}); };
  const stopAccount = subscribeLyssnaAccount(() => {
    const next = cachedLyssnaProfile()?.id;
    if (!hasLyssnaSession() || next !== accountId) {
      accountId = next;
      generation++;
      inFlight = undefined;
      changedAt = 0;
      publish(empty);
    }
    refreshVisible();
  });
  window.addEventListener(lyssnaInstallReady, refreshVisible);
  window.addEventListener("online", refreshVisible);
  document.addEventListener("visibilitychange", refreshVisible);
  const timer = window.setInterval(refreshVisible, refreshInterval);
  refreshVisible();
  return {
    snapshot: () => entries,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    acknowledge,
    dispose() {
      disposed = true;
      generation++;
      stopAccount();
      window.clearInterval(timer);
      window.removeEventListener(lyssnaInstallReady, refreshVisible);
      window.removeEventListener("online", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
      listeners.clear();
    },
  };
}

export type LyssnaNotifications = ReturnType<typeof startLyssnaNotifications>;
