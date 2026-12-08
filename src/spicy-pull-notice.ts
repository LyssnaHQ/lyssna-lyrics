import { cachedLyssnaProfile, lyssnaAccountRequest, lyssnaSessionIdentity, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { readActAs, subscribeActAs } from "./lyssna-act-as";
import type { LyssnaNotifications } from "./lyssna-notifications";

const pullId = "01a251fa-638f-7758-a7c5-f61436211478";
export const spicyRequestUrl = "https://lyssna.org/spicy-email-request-generate";
const dismissalKey = (accountId: string) => `lyssna-lyrics.v1.spicy-pull-notice.${accountId}`;
const dismissed = new Set<string>();

function wasDismissed(accountId: string) {
  if (dismissed.has(accountId)) return true;
  try { return localStorage.getItem(dismissalKey(accountId)) === "1"; }
  catch { return false; }
}

export function dismissSpicyPullNotice(accountId: string) {
  dismissed.add(accountId);
  try { localStorage.setItem(dismissalKey(accountId), "1"); }
  catch { /* Keep the notice dismissed for the current session. */ }
}

async function hasPulledContribution(accountId: string, current: () => boolean) {
  const limit = 200;
  for (let offset = 0; current(); offset += limit) {
    const path = `/v1/users/${encodeURIComponent(accountId)}/contributions?limit=${limit}&offset=${offset}`;
    const response = await lyssnaAccountRequest(path, undefined, undefined, accountId);
    if (!response?.ok || !current()) return;
    const page: unknown = await response.json();
    if (!Array.isArray(page) || !current()) return;
    if (page.some(entry => entry?.pull?.pull_id === pullId && entry.pull.author_id === accountId)) return true;
    if (page.length < limit) return false;
  }
}

export function watchSpicyPullNotice(notifications: LyssnaNotifications, onChange: (accountId?: string) => void) {
  let session: { identity: symbol; checking: boolean; checked: boolean } | undefined;
  let recipient: string | undefined;
  function publish(accountId?: string) {
    const next = accountId && !wasDismissed(accountId) ? accountId : undefined;
    if (next === recipient) return;
    recipient = next;
    onChange(next);
  }

  function refresh() {
    const identity = readActAs() ? undefined : lyssnaSessionIdentity();
    if (identity !== session?.identity) {
      session = identity ? { identity, checking: false, checked: false } : undefined;
      publish();
    }
    const check = session;
    if (!check) return;
    const account = cachedLyssnaProfile();
    if (account?.id && notifications.snapshot().entries.some(entry =>
      entry.kind === "lyrics.pulled" && entry.payload?.pull_id === pullId)) {
      check.checked = true;
      publish(account.id);
      return;
    }
    if (check.checking || check.checked || document.hidden) return;

    const current = () => session === check && !readActAs() && lyssnaSessionIdentity() === check.identity;
    check.checking = true;
    void (async () => {
      const profile = account ?? await readLyssnaProfile();
      if (!profile?.id || !current()) return;
      if (wasDismissed(profile.id)) {
        check.checked = true;
        return;
      }
      const affected = await hasPulledContribution(profile.id, current);
      if (!current() || affected === undefined) return;
      check.checked = true;
      // The account's notification may have arrived while contributions were loading.
      if (affected) publish(profile.id);
    })().catch(() => {}).finally(() => { check.checking = false; });
  }

  const stopAccount = subscribeLyssnaAccount(refresh);
  const stopActAs = subscribeActAs(refresh);
  const stopNotifications = notifications.subscribe(refresh);
  refresh();
  return () => {
    session = undefined;
    stopNotifications();
    stopActAs();
    stopAccount();
  };
}
