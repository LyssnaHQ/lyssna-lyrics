export const whatsNewBell = `[data-testid="whats-new-feed-button"], button[aria-label="What's New" i], button[aria-label="Notifications" i]`;

const navSelector = ".main-globalNav-contentRight, .main-topBar-topbarContentRight, #global-nav-bar";

export function whatsNewTopbar(toggle: () => void) {
  let bell: HTMLElement | undefined;
  let originalPressed: string | null = null;
  let nativeClick = false;

  const restoreBell = () => {
    bell?.removeAttribute("data-lyssna-whats-new-active");
    if (originalPressed === null) bell?.removeAttribute("aria-pressed");
    else bell?.setAttribute("aria-pressed", originalPressed);
  };
  const findBell = () => {
    if (bell?.isConnected) return bell;
    restoreBell();
    const candidate = Array.from(document.querySelectorAll<HTMLElement>(navSelector))
      .map(nav => nav.querySelector<HTMLElement>(whatsNewBell)).find(Boolean);
    bell = candidate?.closest("button") ?? candidate?.querySelector("button") ?? candidate ?? undefined;
    originalPressed = bell?.getAttribute("aria-pressed") ?? null;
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

  return {
    sync(open: boolean) {
      const button = findBell();
      button?.toggleAttribute("data-lyssna-whats-new-active", open);
      if (button?.getAttribute("aria-pressed") !== String(open)) button?.setAttribute("aria-pressed", String(open));
    },
    focus() { findBell()?.focus({ preventScroll: true }); },
    openNative() {
      nativeClick = true;
      try { findBell()?.click(); }
      finally { nativeClick = false; }
    },
    dispose() {
      window.removeEventListener("click", chooseBell, true);
      restoreBell();
    },
  };
}
