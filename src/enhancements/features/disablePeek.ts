import { focusWithoutScroll } from "../../focus";
import { cancelImmediateEvent } from "../../listen";
import { playbarSelectors } from "../../playbar-controls";
import { changedTreeMatches, createScopeLookup, elementsChanged, findElement, findMatch, lyricsSelector } from "../dom";
import { Spicetify, type PlaybarButton } from "../compat";
import { SETTINGS_CHANGED_EVENT, getSettings } from "../config";

const PLAYBAR_ANCHOR_SELECTOR = [
  playbarSelectors.lyrics, playbarSelectors.queue, playbarSelectors.pip, playbarSelectors.fullscreen,
].join(", ");
const sidebarSelectors = {
  proxy: 'button[data-spotify-plus-disable-peek="true"]',
  main: "#main-view, .Root__main-view",
  view: 'aside[aria-label="Now playing view" i], aside.NowPlayingView, aside:has([data-testid="NPV_Panel_OpenDiv"])',
  content: ".Root__right-sidebar-peekContent, [aria-hidden], [inert], [hidden]",
  show: 'button.Root__right-sidebar-overlayButton, button[aria-label="Show Now Playing view" i]',
  close: '[data-testid="PanelHeader_CloseButton"] button',
} as const;
const QUEUE_TARGET_SELECTOR = playbarSelectors.queue + ", " + sidebarSelectors.close;
const PANEL_SELECTOR = `#Desktop_PanelContainer_Id, ${sidebarSelectors.view}`;
const HIDE_BUTTON_SELECTOR =
  `button.main-nowPlayingView-headerCloseButton, button[aria-label="Hide Now Playing view" i], ${sidebarSelectors.close}`;
const NATIVE_NPV_BUTTON_SELECTOR = `button[data-testid="control-button-npv"]:not(${sidebarSelectors.proxy})`;
const NATIVE_PLAYBAR_BUTTON_SELECTOR =
  `${NATIVE_NPV_BUTTON_SELECTOR}, button[data-testid="cover-art-button"]`;
const STRUCTURAL_SELECTOR =
  `${PANEL_SELECTOR}, ${playbarSelectors.bar}, ${PLAYBAR_ANCHOR_SELECTOR}, ${playbarSelectors.extra}, ${sidebarSelectors.main}, ${sidebarSelectors.show}`;
const IGNORED_SELECTOR = `${sidebarSelectors.proxy}, ${lyricsSelector}`;
const ACTIVE_CLASSES = ["main-genericButton-buttonActive", "main-genericButton-buttonActiveDot"];
const ENABLED_CLASS = "spotify-plus-disable-peek";
const BUTTON_WAIT_TIMEOUT = 1200;
const TRANSITION_TIMEOUT = 2500;
const NOW_PLAYING_ICON = `
  <svg height="16" width="16" viewBox="0 0 16 16" fill="currentColor">
    <path d="M11.196 8 6 5v6z"></path>
    <path d="M15.002 1.75A1.75 1.75 0 0 0 13.252 0h-10.5a1.75 1.75 0 0 0-1.75 1.75v12.5c0 .966.783 1.75 1.75 1.75h10.5a1.75 1.75 0 0 0 1.75-1.75zm-1.75-.25a.25.25 0 0 1 .25.25v12.5a.25.25 0 0 1-.25.25h-10.5a.25.25 0 0 1-.25-.25V1.75a.25.25 0 0 1 .25-.25z"></path>
  </svg>
`;

let proxyButton: PlaybarButton | null = null;
let observedSidebar: HTMLElement | null = null;
let observedControls: HTMLElement | null = null;
let sidebarObserver: MutationObserver | null = null;
let controlsObserver: MutationObserver | null = null;
let bodyObserver: MutationObserver | null = null;
let syncScheduled = false;
let desiredOpen: boolean | null = null;
let transitionRunner: Promise<void> | null = null;
let transitionEpoch = 0;
function isEnabled() {
  return getSettings().disablePeek;
}

function setAttribute(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function findPanel(root: ParentNode = document) {
  return root.querySelector<HTMLElement>(PANEL_SELECTOR);
}

function findSidebar(panel = findPanel()) {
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

function isPeekHidden(sidebar: HTMLElement, panel: HTMLElement) {
  return !!(findPanelAncestor(sidebar, '[aria-hidden="true"], [inert], [hidden]', panel) ||
    findMatch(sidebar, ".Root__right-sidebar-peek.Root__right-sidebar-collapsed"));
}

function isQueueOpen() {
  return !!findElement(document, playbarSelectors.queue,
    (button) => button.getAttribute("aria-pressed") === "true" || button.dataset.active === "true"
  );
}

function isNowPlayingOpen() {
  // Spotify retains the previous panel DOM while Queue is entering.
  return !isQueueOpen() && !!findOpenNowPlayingView();
}

function findOpenNowPlayingView() {
  return findElement(document, sidebarSelectors.view,
    (view) =>
      !view.closest('[aria-hidden="true"], [inert], [hidden], .Root__right-sidebar-collapsed')
  );
}

function setProxyOpenState(open: boolean) {
  if (!proxyButton) return;

  const element = proxyButton.element;
  setAttribute(element, "aria-pressed", String(open));
  setAttribute(element, "data-active", String(open));
  for (const name of ACTIVE_CLASSES) element.classList.toggle(name, open);
}

function setProxyState() {
  setProxyOpenState(desiredOpen ?? isNowPlayingOpen());
}

function delay(milliseconds: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });
}

function isNativeButtonAvailable(button: HTMLButtonElement) {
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

function findNativeNowPlayingToggle() {
  const sidebar = findSidebar();
  return findElement(sidebar ?? document, sidebarSelectors.show, isNativeButtonAvailable)
    ?? (sidebar && findOverlay(sidebar))
    ?? findNativePlaybarNowPlayingToggle()
    ?? null;
}

function findNowPlayingCloseButton() {
  return findElement(findOpenNowPlayingView(), HIDE_BUTTON_SELECTOR, isNativeButtonAvailable)
    ?? findNativeNowPlayingToggle();
}

async function waitForNativeButton(targetOpen: boolean, epoch: number) {
  const deadline = performance.now() + BUTTON_WAIT_TIMEOUT;

  while (
    epoch === transitionEpoch &&
    isEnabled() &&
    proxyButton &&
    desiredOpen === targetOpen &&
    performance.now() < deadline
  ) {
    const button = targetOpen ? findNativeNowPlayingToggle() : findNowPlayingCloseButton();
    if (button) return button;
    await delay(50);
  }

  return null;
}

async function waitForNowPlayingState(targetOpen: boolean, epoch: number) {
  const deadline = performance.now() + TRANSITION_TIMEOUT;

  while (
    epoch === transitionEpoch &&
    isEnabled() &&
    proxyButton &&
    performance.now() < deadline
  ) {
    if (isNowPlayingOpen() === targetOpen) {
      await delay(100);
      if (isNowPlayingOpen() === targetOpen) return true;
    }
    await delay(25);
  }

  return false;
}

async function runTransitionQueue(epoch: number) {
  while (epoch === transitionEpoch && isEnabled() && proxyButton) {
    const targetOpen = desiredOpen;
    if (targetOpen === null) return;

    if (isNowPlayingOpen() === targetOpen) {
      desiredOpen = null;
      setProxyState();
      return;
    }

    const nativeButton = await waitForNativeButton(targetOpen, epoch);
    if (epoch !== transitionEpoch || !isEnabled() || !proxyButton) return;
    if (desiredOpen !== targetOpen) continue;

    if (!nativeButton) {
      desiredOpen = null;
      setProxyState();
      Spicetify.showNotification?.("Lyssna Lyrics: Now Playing view is unavailable", true);
      return;
    }

    nativeButton.click();
    const reachedTarget = await waitForNowPlayingState(targetOpen, epoch);
    if (epoch !== transitionEpoch || !isEnabled() || !proxyButton) return;

    if (!reachedTarget) {
      if (desiredOpen === targetOpen) desiredOpen = null;
      setProxyState();
      return;
    }

    if (desiredOpen === targetOpen) desiredOpen = null;
    setProxyState();
  }
}

function startTransitionRunner() {
  if (transitionRunner) return;

  const epoch = transitionEpoch;
  transitionRunner = runTransitionQueue(epoch).finally(() => {
    if (epoch !== transitionEpoch) return;

    transitionRunner = null;
    setProxyState();
    if (desiredOpen !== null) startTransitionRunner();
  });
}

function cancelTransition() {
  transitionEpoch += 1;
  desiredOpen = null;
  transitionRunner = null;
}

// If Spotify ignored a deferred close, the visible panel owns the next
// click. Leave unrelated transitions and new requests alone.
export function resetFailedPeekClose(button: HTMLButtonElement) {
  if (button !== proxyButton?.element || desiredOpen !== false) return;
  cancelTransition();
  setProxyState();
}

function closeNativeRightPanel(readPanel: () => string | undefined) {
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

export function closeSpotifyRightSidebar(readPanel: () => string | undefined) {
  cancelTransition();
  closeNativeRightPanel(readPanel);
  setProxyOpenState(false);
  scheduleSync();
}

function onQueueClick(event: MouseEvent) {
  // Check storage first while inactive, otherwise only for possible Queue clicks.
  if (!bodyObserver && !isEnabled()) return;
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>("button");
  if (!button?.matches(QUEUE_TARGET_SELECTOR)) return;
  if ((bodyObserver && !isEnabled()) || !isNativeButtonAvailable(button)) return;
  const queueOpen = isQueueOpen();
  if (!button.matches(playbarSelectors.queue) && !(queueOpen && findSidebar()?.contains(button))) return;

  cancelTransition();
  setProxyOpenState(false);
  if (!queueOpen) return;

  const toggle = findNativeNowPlayingToggle();
  if (!toggle) return;

  cancelImmediateEvent(event);
  // Native Queue close restores the previous panel. Two synchronous NPV toggles
  // instead move Queue to Now Playing, then Disabled, before the browser paints.
  toggle.click();
  (findNativeNowPlayingToggle() ?? toggle).click();
  if (event.detail > 0) button.blur();
  else focusWithoutScroll(document.querySelector<HTMLButtonElement>(playbarSelectors.queue));
  scheduleSync();
}

function toggleNowPlayingView(event: MouseEvent) {
  if (event.detail > 0 && event.currentTarget instanceof HTMLElement) {
    event.currentTarget.blur();
  }

  desiredOpen = !(desiredOpen ?? isNowPlayingOpen());

  setProxyState();
  startTransitionRunner();
}

function installProxyButton() {
  if (proxyButton || !Spicetify.Playbar?.Button) return;

  proxyButton = new Spicetify.Playbar.Button(
    "Now playing view",
    NOW_PLAYING_ICON,
    undefined,
    false,
    false,
    false
  );
  proxyButton.element.dataset.spotifyPlusDisablePeek = "true";
  proxyButton.element.dataset.testid = "control-button-npv";
  proxyButton.element.dataset.restoreFocusKey = "now_playing_view";
  proxyButton.element.setAttribute("aria-label", "Now playing view");
  proxyButton.element.setAttribute("aria-pressed", "false");
  proxyButton.element.addEventListener("click", toggleNowPlayingView);
  proxyButton.register();
}

function styleProxyButton(nativeButton: HTMLButtonElement) {
  if (!proxyButton) return;

  const element = proxyButton.element;
  const open = element.dataset.active === "true";
  const classes = [...nativeButton.classList].filter((name) =>
    name !== "main-nowPlayingBar-lyricsButton" && !ACTIVE_CLASSES.includes(name));
  if (open) classes.push(...ACTIVE_CLASSES);
  setAttribute(element, "class", classes.join(" "));
  setAttribute(element, "data-encore-id", nativeButton.dataset.encoreId ?? "buttonTertiary");

  const wrapper = element.firstElementChild;
  const nativeWrapper = nativeButton.firstElementChild;
  if (wrapper instanceof HTMLElement && nativeWrapper instanceof HTMLElement) {
    setAttribute(wrapper, "class", nativeWrapper.className);
    setAttribute(wrapper, "aria-hidden", "true");
  }

  const icon = element.querySelector("svg");
  const nativeIcon = nativeButton.querySelector("svg");
  if (icon && nativeIcon) {
    setAttribute(icon, "class", nativeIcon.getAttribute("class") ?? "");
    setAttribute(icon, "style", nativeIcon.getAttribute("style") ?? "");
    setAttribute(icon, "data-encore-id", nativeIcon.dataset.encoreId ?? "icon");
    setAttribute(icon, "role", "img");
    setAttribute(icon, "aria-hidden", "true");
  }
}

function observeControls(container: HTMLElement | null) {
  if (container === observedControls) return;
  controlsObserver?.disconnect();
  observedControls = container;
  controlsObserver = null;
  if (!container) return;
  controlsObserver = new MutationObserver((mutations) => {
    if (syncScheduled) return;
    if (mutations.some(({ target }) => target instanceof Element && target.matches(PLAYBAR_ANCHOR_SELECTOR))) {
      scheduleSync();
    }
  });
  controlsObserver.observe(container, {
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "aria-pressed", "data-active"],
  });
}

function syncProxyButton() {
  if (!proxyButton) return;

  const mappedControls = document.querySelector<HTMLElement>(playbarSelectors.extra);
  const root = mappedControls ?? document.querySelector<HTMLElement>(playbarSelectors.bar) ?? document;
  const nativeButton = root.querySelector<HTMLButtonElement>(playbarSelectors.lyrics) ??
    root.querySelector<HTMLButtonElement>(PLAYBAR_ANCHOR_SELECTOR);
  if (!nativeButton?.parentElement) {
    observeControls(null);
    return;
  }

  let extraControls = mappedControls ?? nativeButton.parentElement;
  if (!mappedControls && !nativeButton.matches(playbarSelectors.lyrics)) {
    // Queue can have a drop-target wrapper. Find its shared control group.
    let parent: HTMLElement | null = extraControls;
    while (parent && parent !== root && parent !== document.body) {
      if (parent.querySelectorAll(PLAYBAR_ANCHOR_SELECTOR).length > 1) {
        extraControls = parent;
        break;
      }
      parent = parent.parentElement;
    }
  }
  observeControls(extraControls);
  const templateButton = findElement<HTMLButtonElement>(extraControls, PLAYBAR_ANCHOR_SELECTOR,
    (candidate) => candidate.dataset.active !== "true" && candidate.getAttribute("aria-pressed") !== "true") ?? nativeButton;
  styleProxyButton(templateButton);

  // Spicetify and SpotiKit place registered buttons in their own containers.
  // Recover after a remount without moving a button the host already placed.
  if (!proxyButton.element.isConnected) extraControls.append(proxyButton.element);
}

function removeProxyButton() {
  cancelTransition();
  proxyButton?.deregister();
  proxyButton = null;
}

// The frame reads the latest DOM state. Once queued, all three observers
// can skip inspecting further mutations until the frame runs.
function scheduleSync() {
  if (syncScheduled) return;

  syncScheduled = true;
  requestAnimationFrame(() => {
    syncScheduled = false;
    syncDisablePeekMode();
  });
}

// Both observers ignore the plugin's own lyrics. Only the sidebar observer
// watches attributes. The body observer also ignores the replacement button.
function affectsPeek(records: MutationRecord[], sidebar?: HTMLElement) {
  const findScope = createScopeLookup(sidebar ? lyricsSelector : IGNORED_SELECTOR);
  const selector = sidebar ? PANEL_SELECTOR : STRUCTURAL_SELECTOR;
  const ignoreRoot = sidebar ? undefined : sidebarSelectors.proxy;
  let previousAttribute: Element | undefined;
  let ignored: Element | null = null;
  for (const record of records) {
    if (record.type === "childList" && !elementsChanged(record)) continue;
    // Both observers receive only element child lists or attributes.
    const target = record.target as Element;
    if (ignored?.contains(target)) continue;
    ignored = findScope(target);
    if (ignored) continue;

    if (record.type === "attributes") {
      // A render can toggle class, aria-hidden and inert on the same node.
      if (previousAttribute === target) continue;
      previousAttribute = target;
      if (target === sidebar || findMatch(target, PANEL_SELECTOR)) return true;
    } else if (changedTreeMatches(record, selector, ignoreRoot)) return true;
  }
  return false;
}

function syncVisibility(sidebar: HTMLElement, panel = findPanel(sidebar)) {
  if (panel) setAttribute(sidebar, "data-spotify-plus-peek-hidden", String(isPeekHidden(sidebar, panel)));
}

function observeSidebar() {
  const panel = findPanel();
  const sidebar = findSidebar(panel);
  if (sidebar) syncVisibility(sidebar, panel);
  if (sidebar === observedSidebar) return;

  delete observedSidebar?.dataset.spotifyPlusPeekHidden;
  sidebarObserver?.disconnect();
  sidebarObserver = null;
  observedSidebar = sidebar;

  if (!sidebar) return;

  sidebarObserver = new MutationObserver((mutations) => {
    // Hide the slot and give its gap back to the main view in the same
    // layout. The proxy button can still wait for the next frame.
    if (mutations.some(record => record.attributeName === "aria-hidden" &&
        (record.target as Element).classList.contains("Root__right-sidebar-peekContent"))) {
      syncVisibility(sidebar);
    }
    if (!syncScheduled && affectsPeek(mutations, sidebar)) scheduleSync();
  });
  sidebarObserver.observe(sidebar, {
    attributes: true,
    attributeFilter: ["class", "aria-hidden", "inert", "hidden"],
    childList: true,
    subtree: true,
  });
}

function startBodyObserver() {
  if (bodyObserver) return;

  bodyObserver = new MutationObserver((mutations) => {
    if (syncScheduled) return;
    if ((observedSidebar && !observedSidebar.isConnected) ||
        (observedControls && !observedControls.isConnected) ||
        (proxyButton && !proxyButton.element.isConnected) ||
        affectsPeek(mutations)) scheduleSync();
  });
  bodyObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

function stopObservers() {
  sidebarObserver?.disconnect();
  sidebarObserver = null;
  delete observedSidebar?.dataset.spotifyPlusPeekHidden;
  observedSidebar = null;
  observeControls(null);
  bodyObserver?.disconnect();
  bodyObserver = null;
}

function syncDisablePeekMode() {
  const enabled = isEnabled();
  document.documentElement.classList.toggle(ENABLED_CLASS, enabled);

  if (!enabled) {
    stopObservers();
    removeProxyButton();
    return;
  }

  observeSidebar();
  startBodyObserver();

  installProxyButton();
  syncProxyButton();
  setProxyState();
}

export function startDisablePeekController() {
  syncDisablePeekMode();
  document.addEventListener("click", onQueueClick, true);

  window.addEventListener(SETTINGS_CHANGED_EVENT, (event) => {
    const key = (event as CustomEvent<{ key?: string }>).detail?.key;
    if (key && key !== "disablePeek") return;
    syncDisablePeekMode();
  });
}
