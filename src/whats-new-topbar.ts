import type { LyssnaNotifications } from "./lyssna-notifications";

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
  clearReleases(): void;
};

function nativeFiber(element: Element) {
  const fields = element as unknown as Record<string, unknown>;
  const key = Object.keys(fields).find(name => name.startsWith("__reactFiber$"));
  return key ? fields[key] as SpotifyFiber | undefined : undefined;
}

function hasNativeReleaseDot(button?: HTMLElement) {
  return !!button && Array.from(button.children).some(child =>
    child.matches('[data-testid="notification-dot"], div:has(> span + svg > circle)') ||
    nativeFiber(child)?.memoizedProps?.[""] === "notification-dot");
}

function clearNativeReleaseDot(button: HTMLElement) {
  if (!hasNativeReleaseDot(button)) return;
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
    unread = notifications.snapshot().unread;
    sync();
  };
  const stopNotifications = notifications.subscribe(updateBadge);
  updateBadge();

  return {
    sync,
    focus() { findBell()?.focus({ preventScroll: true }); },
    releaseBadge: {
      hasNewReleases() { return hasNativeReleaseDot(findBell()); },
      clearReleases() {
        const button = findBell();
        if (button) clearNativeReleaseDot(button);
      },
    } satisfies SpotifyReleaseBadge,
    openNative() {
      nativeClick = true;
      try { findBell()?.click(); }
      finally { nativeClick = false; }
    },
    dispose() {
      stopNotifications();
      window.removeEventListener("click", chooseBell, true);
      restoreBell();
    },
  };
}
