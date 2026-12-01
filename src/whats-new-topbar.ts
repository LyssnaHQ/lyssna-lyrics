import { readActAs, subscribeActAs } from "./lyssna-act-as";
import type { LyssnaNotifications } from "./lyssna-notifications";

export const whatsNewBell = `[data-testid="whats-new-feed-button"], button[aria-label="What's New" i], button[aria-label="Notifications" i]`;

const navSelector = ".main-globalNav-contentRight, .main-topBar-topbarContentRight, #global-nav-bar";

export function whatsNewTopbar(toggle: () => void, notifications: LyssnaNotifications) {
  let bell: HTMLElement | undefined;
  let originalPressed: string | null = null;
  let originalDescription: string | null = null;
  let nativeClick = false;
  let open = false;
  let unread = 0;
  const badge = document.createElement("span");
  badge.className = "lyssna-review-count lyssna-whats-new-count";
  badge.setAttribute("aria-hidden", "true");

  const setDescription = (description: string | null) => {
    if (!bell || bell.getAttribute("aria-description") === description) return;
    if (description === null) bell.removeAttribute("aria-description");
    else bell.setAttribute("aria-description", description);
  };

  const restoreBell = () => {
    bell?.removeAttribute("data-lyssna-whats-new-active");
    if (originalPressed === null) bell?.removeAttribute("aria-pressed");
    else bell?.setAttribute("aria-pressed", originalPressed);
    setDescription(originalDescription);
    badge.remove();
  };
  const findBell = () => {
    if (bell?.isConnected) return bell;
    restoreBell();
    const candidate = Array.from(document.querySelectorAll<HTMLElement>(navSelector))
      .map(nav => nav.querySelector<HTMLElement>(whatsNewBell)).find(Boolean);
    bell = candidate?.closest("button") ?? candidate?.querySelector("button") ?? candidate ?? undefined;
    originalPressed = bell?.getAttribute("aria-pressed") ?? null;
    originalDescription = bell?.getAttribute("aria-description") ?? null;
    return bell;
  };
  const chooseBell = (event: MouseEvent) => {
    if (nativeClick || event.defaultPrevented || event.button !== 0) return;
    const target = event.composedPath()[0];
    const button = findBell();
    if (!(target instanceof Node) || !button?.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
    toggle();
  };
  window.addEventListener("click", chooseBell, true);

  const sync = (pressed = open) => {
    open = pressed;
    const button = findBell();
    if (!button) return;
    button.toggleAttribute("data-lyssna-whats-new-active", open);
    if (button.getAttribute("aria-pressed") !== String(open)) button.setAttribute("aria-pressed", String(open));
    if (unread) {
      const label = unread > 99 ? "99+" : String(unread);
      if (badge.textContent !== label) badge.textContent = label;
      if (badge.parentElement !== button) button.append(badge);
      setDescription(`${unread} unread Lyssna ${unread === 1 ? "notification" : "notifications"}`);
    } else {
      badge.remove();
      setDescription(originalDescription);
    }
  };
  const updateBadge = () => {
    unread = readActAs() ? 0 : notifications.snapshot().filter(item => !item.read).length;
    sync();
  };
  const stopNotifications = notifications.subscribe(updateBadge);
  const stopActAs = subscribeActAs(updateBadge);
  updateBadge();

  return {
    sync,
    focus() { findBell()?.focus({ preventScroll: true }); },
    openNative() {
      nativeClick = true;
      try { findBell()?.click(); }
      finally { nativeClick = false; }
    },
    dispose() {
      stopNotifications();
      stopActAs();
      window.removeEventListener("click", chooseBell, true);
      restoreBell();
    },
  };
}
