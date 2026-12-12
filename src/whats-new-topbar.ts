import type { LyssnaNotifications } from "./lyssna-notifications";
import type { Host } from "./host";
import { releasePage } from "./whats-new-feed";

export const whatsNewBell = `[data-testid="whats-new-feed-button"], button[aria-label="What's New" i], button[aria-label="Notifications" i]`;

const navSelector = ".main-globalNav-contentRight, .main-topBar-topbarContentRight, #global-nav-bar";

type SpotifyHook = {
  memoizedState?: unknown;
  queue?: { lastRenderedState?: unknown; dispatch?(value: boolean): void };
  next?: SpotifyHook;
};
type SpotifyFiber = {
  tag?: number;
  memoizedProps?: { testId?: string; onClick?: unknown; ""?: string };
  memoizedState?: SpotifyHook;
  return?: SpotifyFiber;
};

export type SpotifyReleaseBadge = {
  hasNewReleases(): boolean;
  markSeen(ids: string[], firstAllPage: boolean): void;
};

function nativeFiber(element: Element) {
  const fields = element as unknown as Record<string, unknown>;
  const key = Object.keys(fields).find(name => name.startsWith("__reactFiber$"));
  return key ? fields[key] as SpotifyFiber | undefined : undefined;
}

function nativeReleaseDot(button: HTMLElement) {
  return Array.from(button.children).find(child =>
    child.matches('[data-testid="notification-dot"], div:has(> span + svg > circle)') ||
    nativeFiber(child)?.memoizedProps?.[""] === "notification-dot");
}

function clearNativeReleaseDot(button: HTMLElement) {
  if (!nativeReleaseDot(button)) return;
  let nativeClick: unknown;
  for (let fiber = nativeFiber(button); fiber; fiber = fiber.return) {
    if (fiber.memoizedProps?.testId === "whats-new-feed-button") {
      nativeClick = fiber.memoizedProps.onClick;
      continue;
    }
    if (typeof nativeClick !== "function" || fiber.tag !== 0) continue;
    let ownsClick = false;
    const unread: NonNullable<SpotifyHook["queue"]>[] = [];
    for (let hook = fiber.memoizedState; hook; hook = hook.next) {
      ownsClick ||= Array.isArray(hook.memoizedState) && hook.memoizedState[0] === nativeClick;
      if (hook.memoizedState === true && hook.queue?.lastRenderedState === true && typeof hook.queue.dispatch === "function") {
        unread.push(hook.queue);
      }
    }
    if (ownsClick) {
      // The native click clears this flag and navigates to /content-feed.
      // Reset the same state so Spotify can still show its next notification.
      if (unread.length === 1) unread[0].dispatch?.(false);
      return;
    }
  }
}

export function whatsNewTopbar(toggle: () => void, notifications: LyssnaNotifications, host: Host) {
  let bell: HTMLElement | undefined;
  let originalPressed: string | null = null;
  let originalDescription: string | null = null;
  let nativeClick = false;
  let open = false;
  let unread = 0;
  let releases = new Set<string>();
  let request = 0;
  let nativeDot: Element | undefined;
  let nativeUnread = false;
  const observer = new MutationObserver(() => sync());
  const badge = document.createElement("span");
  badge.className = "lyssna-review-count lyssna-whats-new-count";
  badge.setAttribute("aria-hidden", "true");

  const setDescription = (description: string | null) => {
    if (!bell || bell.getAttribute("aria-description") === description) return;
    if (description === null) bell.removeAttribute("aria-description");
    else bell.setAttribute("aria-description", description);
  };

  const restoreBell = () => {
    observer.disconnect();
    nativeDot?.removeAttribute("data-lyssna-release-dot");
    nativeDot = undefined;
    nativeUnread = false;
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
    if (bell) observer.observe(bell, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-testid"] });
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
    const dot = nativeReleaseDot(button);
    if (dot !== nativeDot) {
      nativeDot?.removeAttribute("data-lyssna-release-dot");
      nativeDot = dot;
      nativeDot?.setAttribute("data-lyssna-release-dot", "");
      nativeUnread = !!dot;
      if (dot) void refreshReleases();
    }
    const total = unread + releases.size;
    if (total || nativeUnread) {
      badge.classList.toggle("has-releases", !!releases.size || nativeUnread);
      const label = total > 99 ? "99+" : total ? String(total) : "";
      if (badge.textContent !== label) badge.textContent = label;
      if (badge.parentElement !== button) button.append(badge);
      const description = [];
      if (unread) description.push(`${unread} unread Lyssna ${unread === 1 ? "notification" : "notifications"}`);
      if (releases.size) description.push(`${releases.size} new Spotify ${releases.size === 1 ? "release" : "releases"}`);
      else if (nativeUnread) description.push("New Spotify releases");
      setDescription(description.join(", "));
    } else {
      badge.remove();
      setDescription(originalDescription);
    }
  };
  async function refreshReleases() {
    const id = ++request;
    const ids = new Set<string>();
    let offset = 0;
    try {
      // Seen pages can precede unread items after opening a filtered feed.
      for (let page = 0; page < 3; page++) {
        const { unseen, next } = await releasePage(host, offset, "all", 100);
        if (id !== request) return;
        for (const item of unseen) ids.add(item);
        if (next === undefined || ids.size > 99) break;
        offset = next;
      }
      releases = ids;
      sync();
    } catch {
      // Keep the last count or Spotify's signal until the feed is available.
    }
  }
  const updateBadge = () => {
    unread = notifications.snapshot().unread;
    sync();
  };
  const stopNotifications = notifications.subscribe(updateBadge);
  updateBadge();
  if (!request) void refreshReleases();
  const refreshTimer = window.setInterval(refreshReleases, 15 * 60_000);

  return {
    sync,
    focus() { findBell()?.focus({ preventScroll: true }); },
    releaseBadge: {
      hasNewReleases() { return nativeUnread || releases.size > 0; },
      markSeen(ids, firstAllPage) {
        const recount = releases.size > 99 || ids.some(id => !releases.has(id));
        if (ids.length) request++;
        for (const id of ids) releases.delete(id);
        const button = findBell();
        if (firstAllPage || (ids.length && !releases.size)) {
          nativeUnread = false;
          if (button) clearNativeReleaseDot(button);
        }
        sync();
        if (recount && ids.length) void refreshReleases();
      },
    } satisfies SpotifyReleaseBadge,
    openNative() {
      nativeClick = true;
      try { findBell()?.click(); }
      finally { nativeClick = false; }
    },
    dispose() {
      request++;
      window.clearInterval(refreshTimer);
      stopNotifications();
      window.removeEventListener("click", chooseBell, true);
      restoreBell();
    },
  };
}
