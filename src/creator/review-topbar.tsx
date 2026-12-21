import { ClipboardCheck, History } from "lucide-react";
import type { Host } from "../host";
import { diagnosticLoggingEnabled, logDiagnostic } from "../diagnostics";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaSessionIdentity, readLyssnaProfile, subscribeLyssnaAccount, type LyssnaProfile } from "../lyssna-account";
import { lyssnaInstallReady } from "../lyssna-api";
import { canReview, reviewQueue } from "./review-api";
import { ignoredReviews } from "./review-ignore";
import { whatsNewBell } from "../whats-new-topbar";

const controlsSelector = ".main-globalNav-contentRight, .main-topBar-topbarContentRight";
const actionRowSelector = ".main-actionButtons";
const friendsSelector = '[data-restore-focus-key="buddy_feed"], button[aria-label="Friend Activity" i]';

function bellAnchor(bell: Element) {
  // Keep Spotify's tooltip and focus wrappers intact when placing siblings.
  const row = bell.closest(actionRowSelector);
  let anchor = bell.closest("button") ?? bell;
  if (!row) return anchor.closest("[data-restore-focus-key]") ?? anchor;
  while (anchor.parentElement && anchor.parentElement !== row) {
    if (anchor.parentElement.querySelectorAll("button").length > 1) break;
    anchor = anchor.parentElement;
  }
  return anchor;
}

export function pendingTopbar(host: Host, toggle: () => void, close: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lyssna-review-topbar lyssna-pending-topbar";
  button.title = "Lyrics awaiting review";
  button.setAttribute("aria-label", button.title);
  button.addEventListener("click", toggle);
  const root = host.mount(button);
  root.render(<History size={20} aria-hidden="true" />);
  let session = lyssnaSessionIdentity();
  function sync(open: boolean) {
    if (!session) return button.remove();
    if (button.getAttribute("aria-pressed") !== String(open)) button.setAttribute("aria-pressed", String(open));
    const bell = document.querySelector(controlsSelector)?.querySelector(whatsNewBell)
      ?? document.getElementById("global-nav-bar")?.querySelector(whatsNewBell);
    if (!bell) return button.remove();
    const anchor = bellAnchor(bell);
    if (anchor.nextElementSibling !== button) anchor.after(button);
  }
  const unsubscribe = subscribeLyssnaAccount(() => {
    const next = lyssnaSessionIdentity();
    if (session === next) return;
    session = next;
    close();
    sync(false);
  });
  sync(false);
  return {
    sync, focus: () => button.focus({ preventScroll: true }),
    dispose() { unsubscribe(); button.removeEventListener("click", toggle); root.unmount(); button.remove(); },
  };
}

export function reviewTopbar(host: Host, toggle: () => void, close: () => void, restore: () => void) {
  const button = document.createElement("button");
  const label = "Review submissions";
  button.type = "button";
  button.className = "lyssna-review-topbar";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", toggle);
  const root = host.mount(button);

  let allowed = false;
  let account: string | undefined;
  let pressed = false;
  let request = 0;
  let countRequest = 0;
  let waiting: string[] = [];
  let placement: string | undefined;
  const reportPlacement = (value: string) => {
    if (!diagnosticLoggingEnabled()) { placement = undefined; return; }
    if (placement === value) return;
    placement = value;
    logDiagnostic("review", "toolbar", { placement });
  };
  const renderCount = (count: number) => {
    button.title = count ? `${count > 99 ? "99+" : count} waiting for review` : label;
    button.setAttribute("aria-label", count ? `${label}, ${count > 99 ? "over 99" : count} waiting` : label);
    root.render(<>
      <ClipboardCheck size={20} aria-hidden="true" />
      {count > 0 && <span className="lyssna-review-count" aria-hidden="true">{count > 99 ? "99+" : count}</span>}
    </>);
  };
  const updateCount = () => {
    const ignored = ignoredReviews.all();
    renderCount(waiting.filter(id => !ignored.has(id)).length);
  };
  const stopIgnoreUpdates = ignoredReviews.subscribe(updateCount);
  renderCount(0);
  const refresh = () => {
    if (!allowed || document.hidden) return;
    const id = ++countRequest;
    void Promise.all([reviewQueue("priority", 100), reviewQueue("backlog", 100)]).then(([priority, backlog]) => {
      if (id !== countRequest || !allowed) return;
      waiting = [...priority, ...backlog].map(submission => submission.id);
      updateCount();
    }).catch(() => {});
  };
  const sync = (open = pressed) => {
    pressed = open;
    if (button.getAttribute("aria-pressed") !== String(open)) button.setAttribute("aria-pressed", String(open));
    if (!allowed) { button.remove(); reportPlacement("unavailable"); return; }
    const nav = document.querySelector(controlsSelector);
    const globalNav = document.getElementById("global-nav-bar");
    const bell = nav?.querySelector(whatsNewBell) ?? globalNav?.querySelector(whatsNewBell);
    if (bell) {
      const wrapper = bellAnchor(bell);
      const next = wrapper.nextElementSibling;
      const anchor = next?.classList.contains("lyssna-pending-topbar") ? next : wrapper;
      if (anchor.nextElementSibling !== button) anchor.after(button);
      reportPlacement("after-bell");
      return;
    }
    const controls = nav ?? globalNav;
    const friends = controls?.querySelector(friendsSelector);
    const row = controls?.querySelector(actionRowSelector);
    if (friends) {
      if (friends.previousElementSibling !== button) friends.before(button);
    } else if (row && row.lastElementChild !== button) row.append(button);
    reportPlacement(friends ? "before-friends" : row ? "action-row" : "no-anchor");
  };
  const updateAccess = () => {
    const id = ++request;
    const apply = (profile?: LyssnaProfile) => {
      if (id !== request) return;
      const hadAccess = allowed;
      const nextAccount = profile?.id ?? profile?.username;
      allowed = canReview(profile?.role);
      if (hadAccess !== allowed && diagnosticLoggingEnabled()) logDiagnostic("review", "toolbar-access", { allowed });
      if (hadAccess && (!allowed || account !== nextAccount)) {
        close();
        countRequest++;
        waiting = [];
        updateCount();
      }
      account = nextAccount;
      sync();
      if (allowed && !hadAccess) restore();
      refresh();
    };
    if (!cachedLyssnaProfile()) apply();
    if (hasLyssnaSession()) void readLyssnaProfile().then((profile) => {
      if (profile) apply(profile);
    }).catch(() => {});
  };
  const stopAccount = subscribeLyssnaAccount(updateAccess);
  window.addEventListener(lyssnaInstallReady, updateAccess);
  const checkVisible = () => { if (!document.hidden) updateAccess(); };
  document.addEventListener("visibilitychange", checkVisible);
  const timer = window.setInterval(checkVisible, 5 * 60_000);
  updateAccess();

  return {
    sync,
    refresh,
    focus() { button.focus({ preventScroll: true }); },
    dispose() {
      request++;
      countRequest++;
      stopIgnoreUpdates();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkVisible);
      stopAccount();
      window.removeEventListener(lyssnaInstallReady, updateAccess);
      button.removeEventListener("click", toggle);
      root.unmount();
      button.remove();
    },
  };
}
