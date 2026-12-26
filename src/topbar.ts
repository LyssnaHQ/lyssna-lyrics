const controls = ".main-globalNav-contentRight, .main-topBar-topbarContentRight";

export const topbar = {
  controls,
  navigation: `${controls}, #global-nav-bar`,
  actions: ".main-actionButtons",
  bell: `[data-testid="whats-new-feed-button"], button[aria-label="What's New" i], button[aria-label="Notifications" i]`,
} as const;

export function findTopbarBell() {
  for (const nav of document.querySelectorAll(topbar.navigation)) {
    const bell = nav.querySelector<HTMLElement>(topbar.bell);
    if (bell) return bell;
  }
}

// Keep Spotify's tooltip and focus wrappers intact when placing siblings.
export function bellAnchor(bell: Element, includeFocusWrapper: boolean) {
  let anchor = bell.closest("button") ?? bell;
  const row = (includeFocusWrapper ? bell : anchor).closest(topbar.actions);
  if (!row) return includeFocusWrapper ? anchor.closest("[data-restore-focus-key]") ?? anchor : anchor;
  while (anchor.parentElement && anchor.parentElement !== row) {
    const buttons = anchor.parentElement.querySelectorAll("button").length;
    if (buttons > 1 || (!includeFocusWrapper && !buttons)) break;
    anchor = anchor.parentElement;
  }
  return anchor;
}
