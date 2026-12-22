import { ClipboardCheck } from "lucide-react";
import type { Host } from "../host";
import { diagnosticLoggingEnabled, logDiagnostic } from "../diagnostics";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaNeedsStaffAccess, readLyssnaProfile, subscribeLyssnaAccount, type LyssnaProfile } from "../lyssna-account";
import { lyssnaInstallReady } from "../lyssna-api";
import type { LyssnaNotifications } from "../lyssna-notifications";
import { isReviewerNotification } from "./submission-feedback";
import { canReview } from "./review-api";
import { clearPendingReviews, pendingSnapshot, readPendingReviews, watchPendingReviews } from "./pending-reviews";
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

export function reviewTopbar(host: Host, notifications: LyssnaNotifications, toggle: () => void, close: () => void, restore: () => void) {
  const button = document.createElement("button");
  const label = "Lyssna clipboard";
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
  let role: string | undefined;
  let reviewer = false;
  let placement: string | undefined;
  const reportPlacement = (value: string) => {
    if (!diagnosticLoggingEnabled()) { placement = undefined; return; }
    if (placement === value) return;
    placement = value;
    logDiagnostic("review", "toolbar", { placement });
  };
  const renderCount = (count: number) => {
    button.title = reviewer ? `${label}, ${count} pending review` : count ? `${label}, ${count > 99 ? "99+" : count} ${count === 1 ? "item needs" : "items need"} attention` : label;
    button.setAttribute("aria-label", button.title);
    root.render(<>
      <ClipboardCheck size={20} aria-hidden="true" />
      {count > 0 && <span className="lyssna-review-count" aria-hidden="true">{count > 99 ? "99+" : count}</span>}
    </>);
  };
  const updateCount = () => {
    const ignored = ignoredReviews.all();
    if (reviewer) {
      const rows = pendingSnapshot(account);
      return renderCount(rows?.filter(row => row.submitter_id !== account && !ignored.has(row.id)).length ?? 0);
    }
    const ids = new Set<string>();
    for (const entry of notifications.snapshot().entries) {
      if (entry.read) continue;
      const id = entry.payload?.submission_id;
      if (isReviewerNotification(entry) && id && ignored.has(id)) continue;
      if (isReviewerNotification(entry) || entry.kind === "submission.changes_requested" || entry.kind === "submission.comment")
        ids.add(id ?? entry.id);
    }
    renderCount(ids.size);
  };
  const stopIgnoreUpdates = ignoredReviews.subscribe(updateCount);
  const stopNotifications = notifications.subscribe(updateCount);
  updateCount();
  const stopPending = watchPendingReviews(updateCount);
  const sync = (open = pressed) => {
    pressed = open;
    if (button.getAttribute("aria-pressed") !== String(open)) button.setAttribute("aria-pressed", String(open));
    if (!allowed) { button.remove(); reportPlacement("unavailable"); return; }
    const nav = document.querySelector(controlsSelector);
    const globalNav = document.getElementById("global-nav-bar");
    const bell = nav?.querySelector(whatsNewBell) ?? globalNav?.querySelector(whatsNewBell);
    if (bell) {
      const anchor = bellAnchor(bell);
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
  let checkedAt = 0;
  const updateAccess = () => {
    const id = ++request;
    const apply = (profile?: LyssnaProfile) => {
      if (id !== request) return;
      const hadAccess = allowed;
      const nextAccount = profile?.id ?? profile?.username;
      const nextReviewer = canReview(profile?.role) && !lyssnaNeedsStaffAccess(false);
      allowed = !!profile?.id;
      if (hadAccess !== allowed && diagnosticLoggingEnabled()) logDiagnostic("review", "toolbar-access", { allowed });
      if (hadAccess && (!allowed || account !== nextAccount || role !== profile?.role || reviewer !== nextReviewer)) {
        close();
        clearPendingReviews();
      }
      account = nextAccount;
      role = profile?.role;
      reviewer = nextReviewer;
      updateCount();
      if (reviewer && account && !document.hidden && !pressed)
        void readPendingReviews(account, 90_000).catch(() => {});
      sync();
      if (allowed && !hadAccess) restore();
    };
    apply(cachedLyssnaProfile());
    if (hasLyssnaSession()) void readLyssnaProfile().then((profile) => {
      if (profile) { checkedAt = Date.now(); apply(profile); }
    }).catch(() => {});
  };
  const stopAccount = subscribeLyssnaAccount(updateAccess);
  window.addEventListener(lyssnaInstallReady, updateAccess);
  const checkVisible = () => { if (!document.hidden && Date.now() - checkedAt >= 60_000) updateAccess(); };
  document.addEventListener("visibilitychange", checkVisible);
  const timer = window.setInterval(checkVisible, 5 * 60_000);
  updateAccess();

  return {
    sync,
    focus() { button.focus({ preventScroll: true }); },
    dispose() {
      request++;
      stopPending();
      clearPendingReviews();
      stopNotifications();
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
