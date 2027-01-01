import { playbarSelectors } from "../../playbar-controls";
import { findElement, findMatch } from "../dom";

// Keep native Spotify selectors and fallbacks independent of the proxy button.
export const sidebarSelectors = {
  proxy: 'button[data-spotify-plus-disable-peek="true"]',
  main: "#main-view, .Root__main-view",
  view: 'aside[aria-label="Now playing view" i], aside.NowPlayingView, aside:has([data-testid="NPV_Panel_OpenDiv"])',
  content: ".Root__right-sidebar-peekContent, [aria-hidden], [inert], [hidden]",
  show: 'button.Root__right-sidebar-overlayButton, button[aria-label="Show Now Playing view" i]',
  close: '[data-testid="PanelHeader_CloseButton"] button',
} as const;

const PANEL_SELECTOR = `#Desktop_PanelContainer_Id, ${sidebarSelectors.view}`;
export const HIDE_BUTTON_SELECTOR =
  `button.main-nowPlayingView-headerCloseButton, button[aria-label="Hide Now Playing view" i], ${sidebarSelectors.close}`;
const NATIVE_NPV_BUTTON_SELECTOR = `button[data-testid="control-button-npv"]:not(${sidebarSelectors.proxy})`;
const NATIVE_PLAYBAR_BUTTON_SELECTOR =
  `${NATIVE_NPV_BUTTON_SELECTOR}, button[data-testid="cover-art-button"]`;

export const PANEL_BUTTONS = `${sidebarSelectors.show},${HIDE_BUTTON_SELECTOR},${NATIVE_PLAYBAR_BUTTON_SELECTOR}`;

function nativePanelVisible(panel: Element) {
  // Ignore our own Peek marker here. This result also decides when the
  // host has reopened a panel and the marker needs to be removed.
  return !panel.closest('[aria-hidden="true"], [inert], [hidden], .Root__right-sidebar-collapsed');
}

export function preferredPanel(root: ParentNode, selector: string) {
  const first = root.querySelector<HTMLElement>(selector);
  // Keep the collapsed shell for Peek controls when no sibling is open.
  if (!first || nativePanelVisible(first)) return first;
  return findElement(root, selector, nativePanelVisible) ?? first;
}

export function findPanel(root: ParentNode = document) {
  return preferredPanel(root, PANEL_SELECTOR);
}

export function findSidebar(panel = findPanel()) {
  if (!panel) return null;

  const mappedSidebar = panel.closest<HTMLElement>('.Root__right-sidebar');
  if (mappedSidebar) return mappedSidebar;

  const mainView = document.querySelector<HTMLElement>(sidebarSelectors.main);
  let ancestor: HTMLElement | null = panel;
  while (ancestor && ancestor !== document.body) {
    // The sidebar and main view share the layout parent, even when classes change.
    if (mainView && ancestor.parentElement === mainView.parentElement) {
      return ancestor !== mainView && !ancestor.contains(mainView) ? ancestor : null;
    }
    ancestor = ancestor.parentElement;
  }

  // A detached layout can still expose the peek content and its show button.
  const content = panel.closest<HTMLElement>(sidebarSelectors.content);
  const wrapper = content?.parentElement;
  return wrapper?.querySelector(sidebarSelectors.show) && !wrapper.contains(mainView)
    ? wrapper
    : null;
}

function findPanelAncestor(sidebar: HTMLElement, selector: string, panel: HTMLElement | null = null) {
  // On older layouts the sidebar itself can be the outer panel.
  if (!panel || panel === sidebar) panel = findPanel(sidebar);
  const ancestor = panel?.closest<HTMLElement>(selector);
  return ancestor && ancestor !== sidebar && sidebar.contains(ancestor) ? ancestor : null;
}

export function isPeekHidden(sidebar: HTMLElement, panel: HTMLElement) {
  return !!(findPanelAncestor(sidebar, '[aria-hidden="true"], [inert], [hidden]', panel) ||
    findMatch(sidebar, ".Root__right-sidebar-peek.Root__right-sidebar-collapsed"));
}

export function isQueueOpen() {
  return !!findElement(document, playbarSelectors.queue,
    (button) => button.getAttribute("aria-pressed") === "true" || button.dataset.active === "true"
  );
}

export function isNowPlayingOpen() {
  // Spotify retains the previous panel DOM while Queue is entering.
  return !isQueueOpen() && !!findOpenNowPlayingView();
}

function findOpenNowPlayingView() {
  return findElement(document, sidebarSelectors.view, nativePanelVisible);
}

export function isNativeButtonAvailable(button: HTMLButtonElement) {
  return button.isConnected && !button.disabled &&
    button.getAttribute("aria-disabled") !== "true" &&
    !button.closest('[inert], [aria-hidden="true"], [hidden]');
}

function findNativePlaybarNowPlayingToggle() {
  const playbar = document.querySelector<HTMLElement>(playbarSelectors.bar);
  return findElement(playbar ?? document, NATIVE_PLAYBAR_BUTTON_SELECTOR, isNativeButtonAvailable);
}

// Spotify localizes the overlay label. Only use the unique button outside the panel.
function findOverlay(sidebar: HTMLElement) {
  const content = findPanelAncestor(sidebar, sidebarSelectors.content);
  if (!content) return;
  let overlay: HTMLButtonElement | undefined;
  for (const button of sidebar.querySelectorAll("button")) {
    if (content.contains(button)) continue;
    if (overlay) return;
    overlay = button;
  }
  return overlay && isNativeButtonAvailable(overlay) ? overlay : undefined;
}

export function findNativeNowPlayingToggle() {
  const sidebar = findSidebar();
  return findElement(sidebar ?? document, sidebarSelectors.show, isNativeButtonAvailable)
    ?? (sidebar && findOverlay(sidebar))
    ?? findNativePlaybarNowPlayingToggle()
    ?? null;
}

export function findNowPlayingCloseButton() {
  return findElement(findOpenNowPlayingView(), HIDE_BUTTON_SELECTOR, isNativeButtonAvailable)
    ?? findNativeNowPlayingToggle();
}

export function closeNativeRightPanel(readPanel: () => string | undefined) {
  const active = readPanel();
  if (active === "disabled") return;
  if (active === "now_playing_view" || (!active && isNowPlayingOpen())) {
    const toggle = findElement(document,
      `${NATIVE_NPV_BUTTON_SELECTOR}:is([aria-pressed="true"], [data-active="true"], .main-genericButton-buttonActive)`,
      isNativeButtonAvailable);
    (toggle ?? findNowPlayingCloseButton())?.click();
    return;
  }

  const sidebar = findSidebar();
  const close = sidebar && findElement(sidebar, sidebarSelectors.close, isNativeButtonAvailable);
  if (!active && !isQueueOpen() && !close) return;

  // Panels such as Queue can return to Now Playing when Spotify closes them.
  if (active && close) close.click();
  let panel = readPanel();
  if (panel === "disabled") return;

  const toggle = findNativePlaybarNowPlayingToggle() ?? findNativeNowPlayingToggle();
  if (!toggle) {
    if (!active) close?.click();
    if (readPanel() === "now_playing_view") findNowPlayingCloseButton()?.click();
    return;
  }
  if (panel !== "now_playing_view") {
    toggle.click();
    panel = readPanel();
  }
  if (!panel || panel === "now_playing_view") {
    (isNativeButtonAvailable(toggle) ? toggle : findNativeNowPlayingToggle())?.click();
  }
}
