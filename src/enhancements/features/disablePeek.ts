import { focusWithoutScroll } from "../../focus";
import { cancelImmediateEvent } from "../../listen";
import { playbarSelectors } from "../../playbar-controls";
import { changedTreeMatches, createScopeLookup, elementsChanged, findElement, findMatch, lyricsSelector } from "../dom";
import { Spicetify, type PlaybarButton } from "../compat";
import { SETTINGS_CHANGED_EVENT, getSettings } from "../config";
import {
  closeNativeRightPanel, findNativeNowPlayingToggle, findNowPlayingCloseButton,
  findPanel, findSidebar, isNativeButtonAvailable, isNowPlayingOpen, isPeekHidden,
  isQueueOpen, PANEL_BUTTONS, sidebarSelectors,
} from "./peek-controls";

const PLAYBAR_ANCHOR_SELECTOR = [
  playbarSelectors.lyrics, playbarSelectors.queue, playbarSelectors.pip, playbarSelectors.fullscreen,
].join(", ");
const QUEUE_TARGET_SELECTOR = playbarSelectors.queue + ", " + sidebarSelectors.close;
const PANEL_ANCHORS = "aside, #Desktop_PanelContainer_Id, .Root__right-sidebar-peekContent, .Root__right-sidebar-peek";
const STRUCTURAL_SELECTOR =
  `${PANEL_ANCHORS}, [data-testid=NPV_Panel_OpenDiv], ${playbarSelectors.bar}, ${PLAYBAR_ANCHOR_SELECTOR}, ${playbarSelectors.extra}, ${sidebarSelectors.main}, ${sidebarSelectors.show}`;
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

function isEnabled() {
  return getSettings().disablePeek;
}

function setAttribute(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function setProxyOpenState(open: boolean) {
  if (!proxyButton) return;

  const element = proxyButton.element;
  setAttribute(element, "aria-pressed", String(open));
  setAttribute(element, "data-active", String(open));
  for (const name of ACTIVE_CLASSES) element.classList.toggle(name, open);
}

type PanelRequest = {
  desired: boolean;
  sent?: boolean;
  deadline: number;
  retry?: number;
  availability?: MutationObserver;
};

let transition: PanelRequest | undefined;

function cancelTransition() {
  window.clearTimeout(transition?.retry);
  transition?.availability?.disconnect();
  transition = undefined;
}

// The normal sidebar observers track Spotify's response. Watch for missing
// or disabled buttons only while waiting for one to become usable.
function waitForChange(request: PanelRequest) {
  if (request.sent === undefined) {
    request.availability ??= new MutationObserver(records => {
      const panel = observedSidebar && findPanel(observedSidebar);
      for (const record of records) {
        const target = record.target as Element;
        const selector = observedSidebar?.contains(target) && !panel?.contains(target) ? "button" : PANEL_BUTTONS;
        if (record.type === "attributes" ? findMatch(target, selector) : changedTreeMatches(record, selector))
          return syncProxyState();
      }
    });
    const attributeFilter = [
      "disabled", "aria-disabled", "hidden", "aria-hidden", "inert", "class", "aria-label", "data-testid",
    ];
    for (const root of [observedSidebar, document.querySelector(playbarSelectors.bar)]) {
      request.availability.observe(root ?? document.body, { subtree: true, childList: true, attributeFilter });
      const hidden = root?.parentElement?.closest("[hidden],[aria-hidden=true],[inert]");
      if (hidden) request.availability.observe(hidden, { attributeFilter });
    }
  }
  // Fallback for Spotify layouts outside the usual sidebar and playbar.
  request.retry = window.setTimeout(() => {
    if (proxyButton && isEnabled()) syncProxyState();
    else cancelTransition();
  }, Math.min(250, request.deadline - performance.now()));
}

function syncProxyState(open = isNowPlayingOpen()) {
  const request = transition;
  if (!request) return setProxyOpenState(open);

  window.clearTimeout(request.retry);
  const now = performance.now();
  if (request.sent !== undefined && request.sent !== open) {
    // Finish the previous click before honoring a reversal.
    if (now < request.deadline) return waitForChange(request);
  } else if (request.desired !== open) {
    if (request.sent !== undefined) {
      request.sent = undefined;
      request.deadline = now + BUTTON_WAIT_TIMEOUT;
    }
    if (now < request.deadline) {
      const button = open ? findNowPlayingCloseButton() : findNativeNowPlayingToggle();
      if (!button) return waitForChange(request);
      request.availability?.disconnect();
      request.sent = request.desired;
      request.deadline = now + TRANSITION_TIMEOUT;
      button.click();
      if (transition === request) syncProxyState();
      return;
    }
    Spicetify.showNotification?.("Lyssna Lyrics: Now Playing view is unavailable", true);
  }
  cancelTransition();
  setProxyOpenState(open);
}

// If Spotify ignored a deferred close, the visible panel owns the next
// click. Leave unrelated transitions and new requests alone.
export function resetFailedPeekClose(button: HTMLButtonElement) {
  if (button !== proxyButton?.element || transition?.desired !== false) return;
  cancelTransition();
  syncProxyState();
}

export function closeSpotifyRightSidebar(readPanel: () => string | undefined) {
  cancelTransition();
  closeNativeRightPanel(readPanel);
  setProxyOpenState(false);
  scheduleSync();
}

function onQueueClick(event: MouseEvent) {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>("button");
  if (!button?.matches(QUEUE_TARGET_SELECTOR)) return;
  if (!isEnabled() || !isNativeButtonAvailable(button)) return;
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

  if (!isEnabled()) return;
  const open = isNowPlayingOpen();
  if (transition) transition.desired = !transition.desired;
  else transition = { desired: !open, deadline: performance.now() + BUTTON_WAIT_TIMEOUT };

  setProxyOpenState(transition.desired);
  syncProxyState(open);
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

function scheduleSync() {
  // Confirm the host state before another panel can replace it in this frame.
  if (transition) syncProxyState();
  if (syncScheduled) return;

  syncScheduled = true;
  requestAnimationFrame(() => {
    syncScheduled = false;
    syncDisablePeekMode();
  });
}

// Lyrics and the proxy can remount many times without changing Spotify's layout.
function affectsPeek(records: MutationRecord[]) {
  const findScope = createScopeLookup(IGNORED_SELECTOR);
  let ignored: Element | null = null;
  for (const record of records) {
    if (!elementsChanged(record)) continue;
    const target = record.target as Element;
    if (ignored?.contains(target)) continue;
    ignored = findScope(target);
    if (!ignored && changedTreeMatches(record, STRUCTURAL_SELECTOR, sidebarSelectors.proxy)) return true;
  }
  return false;
}

function syncVisibility(sidebar: HTMLElement, panel = findPanel(sidebar)) {
  if (panel) setAttribute(sidebar, "data-spotify-plus-peek-hidden", String(isPeekHidden(sidebar, panel)));
}

// Observe the panel's visibility path, not each list row or lyric.
// The body observer reconnects these paths when Spotify replaces a wrapper.
function observeSidebar() {
  const panel = findPanel();
  const sidebar = findSidebar(panel);
  if (sidebar) syncVisibility(sidebar, panel);
  sidebarObserver?.disconnect();
  if (sidebar !== observedSidebar) {
    delete observedSidebar?.dataset.spotifyPlusPeekHidden;
    observedSidebar = sidebar;
  }
  if (!sidebar) return;

  sidebarObserver ??= new MutationObserver(records => {
    // Return the gap to the main view in the same layout.
    if (observedSidebar && records.some(record => record.attributeName !== "aria-label" &&
        (record.attributeName !== "class" || record.target === observedSidebar ||
          (record.target as Element).classList.contains("Root__right-sidebar-peek")))) {
      syncVisibility(observedSidebar);
    }
    scheduleSync();
  });
  const targets = new Set<Element>([sidebar]);
  for (const anchor of sidebar.querySelectorAll(PANEL_ANCHORS)) {
    for (let node: Element | null = anchor; node && !targets.has(node); node = node.parentElement)
      targets.add(node);
  }
  const attributeFilter = ["class", "aria-hidden", "inert", "hidden", "aria-label"];
  for (const target of targets) sidebarObserver.observe(target, { attributeFilter });
}

function startBodyObserver() {
  if (bodyObserver) return;

  bodyObserver = new MutationObserver((mutations) => {
    if (syncScheduled && !transition) return;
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
  syncProxyState();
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
