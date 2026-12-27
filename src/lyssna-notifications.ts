import { ignoreFailure } from "./ignore-failure";
import { indexById } from "./index-by-id";
import { createChangeListeners } from "./change-listeners";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { lyssnaInstallReady } from "./lyssna-api";
import { readActAs, subscribeActAs, withActAs } from "./lyssna-act-as";

export type LyssnaNotification = {
  id: string;
  kind: string;
  payload: { submission_id?: string; song_id?: string; song?: string; name?: string; resubmitted?: boolean; pull_id?: string };
  read: boolean;
  created_at: string;
};

type NotificationSnapshot = {
  entries: readonly LyssnaNotification[];
  unread: number;
  before?: string;
};

const empty: NotificationSnapshot = { entries: [], unread: 0 };
const refreshInterval = 5 * 60_000;
const minimumRefreshAge = 30_000;

function countUnread(entries: readonly LyssnaNotification[]) {
  let count = 0;
  for (const entry of entries) if (!entry.read) count++;
  return count;
}

function unreadIds(entries: readonly LyssnaNotification[], matches: (entry: LyssnaNotification) => boolean) {
  const ids: string[] = [];
  for (const entry of entries) if (!entry.read && matches(entry)) ids.push(entry.id);
  return ids;
}

export function startLyssnaNotifications() {
  let snapshot = empty;
  let accountId = cachedLyssnaProfile()?.id;
  let actingAs = readActAs();
  let changedAt = 0;
  let generation = 0;
  let disposed = false;
  let inFlight: Promise<void> | undefined;
  const listeners = createChangeListeners();

  const publish = (next: NotificationSnapshot) => {
    if (snapshot === next) return;
    snapshot = next;
    listeners.notify();
  };

  async function loadPage(before?: string, force = false) {
    if (disposed || !hasLyssnaSession()) return;
    if (inFlight) return inFlight;
    if (!before && !force && Date.now() - changedAt < minimumRefreshAge) return;
    const current = generation;
    const target = actingAs;
    const limit = before ? 50 : 200;
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) { params.set("unread", "true"); params.set("before", before); }
    const path = `/v1/me/notifications?${params}`;
    const request = (async () => {
      const account = cachedLyssnaProfile() ?? await readLyssnaProfile();
      if (current !== generation) return;
      if (!account?.id) throw new Error("Couldn’t identify the Lyssna account for notifications.");
      if (target && account.role !== "admin") throw new Error("Only admins can view another account’s notifications.");
      accountId = account.id;
      const response = await lyssnaAccountRequest(target ? withActAs(path, target) : path, undefined, undefined, accountId);
      if (current !== generation) return;
      if (!response?.ok) throw new Error("Couldn’t load Lyssna notifications. Try again.");
      const header = response.headers.get("Lyssna-Unread") ?? "";
      const total = /^\d+$/.test(header) ? Number(header) : NaN;
      const hasTotal = Number.isSafeInteger(total);
      // A server without the new contract can ignore "as" and send the admin's own notifications.
      if (target && !hasTotal) throw new Error("Act as notifications are unavailable on this Lyssna API version.");
      const next: unknown = await response.json();
      if (!Array.isArray(next)) throw new Error("Lyssna returned an invalid notification list.");
      if (current !== generation) return;
      const page = next as LyssnaNotification[];
      const entries = before ? [...indexById(snapshot.entries, page).values()] : page;
      const loadedUnread = countUnread(entries);
      const unread = hasTotal ? total : loadedUnread;
      const last = page.at(-1)?.id;
      if (!before) changedAt = Date.now();
      publish({ entries, unread, before: page.length === limit && unread > loadedUnread && last !== before ? last : undefined });
    })();
    inFlight = request;
    try { await request; }
    finally { if (inFlight === request) inFlight = undefined; }
  }

  async function acknowledge(ids: readonly string[] | "all") {
    const owner = accountId;
    if (disposed || !owner || actingAs || readActAs() || cachedLyssnaProfile()?.id !== owner) return;
    // Only an explicit "all" can send the API's account-wide empty list.
    const selected = ids === "all" ? undefined : new Set(ids);
    const unread = selected ? unreadIds(snapshot.entries, entry => selected.has(entry.id)) : [];
    if (selected ? !unread.length : !snapshot.unread && !countUnread(snapshot.entries)) return;
    const response = await lyssnaAccountRequest("/v1/me/notifications/read", { ids: unread }, undefined, owner);
    if (!response?.ok) throw new Error("Couldn’t mark the notifications as read. Try again.");
    if (disposed || actingAs || readActAs() || accountId !== owner || cachedLyssnaProfile()?.id !== owner) return;
    generation++;
    inFlight = undefined;
    changedAt = Date.now();
    const read = ids === "all" ? undefined : new Set(unread);
    // The snapshot may have changed during the request. Apply the confirmed
    // IDs to the latest page and count only newly read entries.
    let remaining = 0, changed = 0;
    const entries = snapshot.entries.map(entry => {
      if (entry.read) return entry;
      if (read && !read.has(entry.id)) {
        remaining++;
        return entry;
      }
      changed++;
      return { ...entry, read: true };
    });
    const total = ids === "all" ? 0 : Math.max(remaining, snapshot.unread - changed);
    publish({ entries, unread: total, before: total > remaining ? snapshot.before : undefined });
  }

  const refresh = (force = false) => loadPage(undefined, force);
  const loadOlder = async () => {
    const current = generation;
    await inFlight;
    if (current === generation && snapshot.before) await loadPage(snapshot.before);
  };
  async function acknowledgeApprovals(isApproved: (entry: LyssnaNotification) => boolean) {
    if (disposed || actingAs || !hasLyssnaSession()) return;
    const current = generation;
    await inFlight;
    while (current === generation && snapshot.before) {
      const before = snapshot.before;
      await loadOlder();
      if (snapshot.before === before) return;
    }
    if (current === generation) await acknowledge(unreadIds(snapshot.entries, isApproved));
  }
  const refreshVisible = () => { if (!document.hidden) void refresh().catch(ignoreFailure); };
  const reset = () => {
    generation++;
    inFlight = undefined;
    changedAt = 0;
    publish(empty);
  };
  const stopAccount = subscribeLyssnaAccount(() => {
    const next = cachedLyssnaProfile()?.id;
    if (!hasLyssnaSession() || next !== accountId) {
      accountId = next;
      reset();
    }
    refreshVisible();
  });
  const stopActAs = subscribeActAs(() => {
    const next = readActAs();
    if (next?.id === actingAs?.id) return;
    actingAs = next;
    reset();
    refreshVisible();
  });
  window.addEventListener(lyssnaInstallReady, refreshVisible);
  window.addEventListener("online", refreshVisible);
  document.addEventListener("visibilitychange", refreshVisible);
  const timer = window.setInterval(refreshVisible, refreshInterval);
  refreshVisible();
  return {
    snapshot: () => snapshot,
    subscribe: listeners.subscribe,
    refresh,
    loadOlder,
    acknowledge,
    acknowledgeApprovals,
    dispose() {
      disposed = true;
      generation++;
      stopAccount();
      stopActAs();
      window.clearInterval(timer);
      window.removeEventListener(lyssnaInstallReady, refreshVisible);
      window.removeEventListener("online", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
      listeners.clear();
    },
  };
}

export type LyssnaNotifications = ReturnType<typeof startLyssnaNotifications>;
