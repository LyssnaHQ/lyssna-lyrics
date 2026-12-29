import pickerMarkup from "./device-picker-dialog.html?raw";
import { cancelEvent } from "../../listen";
import { ignoredRoot } from "../dom";
import { Spicetify } from "../compat";
import type { Host, Root } from "../../host";
import { getConnectDevicesApi } from "../../spotify-connect";
import { createDeviceList } from "./device-list";
import { SETTINGS_CHANGED_EVENT, getSettings } from "../config";

const CONNECT_BUTTON_SELECTOR =
  'button[aria-label="Connect to a device"], button[data-restore-focus-key="device_picker"]';
const CONNECT_BAR_TEXT_SELECTOR =
  ".main-connectBar-connected .main-connectBar-textButton";
const CONNECT_SIDEBAR_SELECTOR = 'aside[aria-label="Connect to a device"]';
const CONNECT_TOOLTIP_LABEL = "Connect to a device";
const CONNECT_PROXY_SELECTOR = 'button[data-spotify-plus-device-picker-proxy="true"]';

const CONNECT_TARGET_SELECTOR = CONNECT_PROXY_SELECTOR + ", " + CONNECT_BAR_TEXT_SELECTOR;

let watching = false;
type Popup = {
  root: HTMLDivElement;
  button: HTMLElement;
  contents: Root;
  timer?: number;
};

let popup: Popup | undefined;
let managedTooltipRoot: HTMLDivElement | null = null;
let managedTooltipButton: HTMLElement | null = null;

function isEnabled() {
  return getSettings().restoreOldDevicePicker;
}

function hideConnectSidebar() {
  const sidebars = document.querySelectorAll<HTMLElement>(CONNECT_SIDEBAR_SELECTOR);
  for (const sidebar of sidebars) {
    sidebar.style.display = "none";
  }
}

function showConnectSidebar() {
  const sidebars = document.querySelectorAll<HTMLElement>(CONNECT_SIDEBAR_SELECTOR);
  for (const sidebar of sidebars) {
    if (sidebar.style.display === "none") {
      sidebar.style.display = "";
    }
  }
}

function isConnectTooltipRoot(element: Element) {
  if (!element.matches("[data-tippy-root]")) {
    return false;
  }

  const tooltip = element.querySelector<HTMLElement>('[role="tooltip"]');
  return tooltip?.textContent?.trim() === CONNECT_TOOLTIP_LABEL;
}

function hideConnectTooltips() {
  const tooltipRoots = Array.from(
    document.querySelectorAll<HTMLElement>("[data-tippy-root]")
  ).filter((element) => isConnectTooltipRoot(element));

  for (const tooltipRoot of tooltipRoots) {
    tooltipRoot.style.display = "none";
    window.setTimeout(() => {
      tooltipRoot.remove();
    }, 0);
  }
}

function setButtonOpenState(button: HTMLElement, open: boolean) {
  button.classList.toggle("main-genericButton-buttonActive", open);
  button.classList.toggle("main-genericButton-buttonActiveDot", open);
  button.setAttribute("aria-pressed", open ? "true" : "false");
  button.dataset.spotifyPlusDevicePickerOpen = open ? "true" : "false";

  if (open) {
    button.removeAttribute("aria-label");
    button.removeAttribute("title");
    button.removeAttribute("aria-describedby");
    hideManagedTooltip();
    return;
  }

  button.setAttribute("aria-label", CONNECT_TOOLTIP_LABEL);
  hideManagedTooltip();
}

function positionManagedTooltip() {
  if (!managedTooltipRoot || !managedTooltipButton?.isConnected) {
    hideManagedTooltip();
    return;
  }

  const buttonRect = managedTooltipButton.getBoundingClientRect();
  const tooltipRect = managedTooltipRoot.getBoundingClientRect();
  const gap = 10;
  const left = Math.min(
    window.innerWidth - tooltipRect.width - 8,
    Math.max(8, buttonRect.left + buttonRect.width / 2 - tooltipRect.width / 2)
  );
  const top = Math.max(8, buttonRect.top - tooltipRect.height - gap);

  managedTooltipRoot.style.left = `${left}px`;
  managedTooltipRoot.style.top = `${top}px`;
}

function showManagedTooltip(button: HTMLElement) {
  if (button.dataset.spotifyPlusDevicePickerOpen === "true") {
    return;
  }

  if (!managedTooltipRoot) {
    managedTooltipRoot = document.createElement("div");
    managedTooltipRoot.className = "SpotifyPlusManagedDeviceTooltipRoot";
    managedTooltipRoot.setAttribute("data-tippy-root", "");
    managedTooltipRoot.style.pointerEvents = "none";
    managedTooltipRoot.style.zIndex = "9999";
    managedTooltipRoot.style.position = "fixed";
    managedTooltipRoot.style.inset = "0 auto auto 0";
    managedTooltipRoot.style.margin = "0";
    managedTooltipRoot.innerHTML = `
      <div id="context-menu" data-placement="top">
        <div class="main-contextMenu-tippy">
          <span id="hover-or-focus-tooltip" role="tooltip">${CONNECT_TOOLTIP_LABEL}</span>
        </div>
      </div>
    `;
    document.body.appendChild(managedTooltipRoot);
  }

  managedTooltipButton = button;
  positionManagedTooltip();
}

function hideManagedTooltip() {
  managedTooltipRoot?.remove();
  managedTooltipRoot = null;
  managedTooltipButton = null;
}

function createManagedButton(sourceButton: HTMLElement, host: Host) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.spotifyPlusDevicePickerProxy = "true";
  button.dataset.encoreId = sourceButton.getAttribute("data-encore-id") ?? "buttonTertiary";
  button.className = sourceButton.className;
  button.innerHTML = sourceButton.innerHTML;

  button.style.position = "relative";
  button.style.overflow = "visible";

  setButtonOpenState(button, false);
  button.addEventListener("mouseover", () => {
    showManagedTooltip(button);
  });
  button.addEventListener("mouseout", () => {
    hideManagedTooltip();
  });
  button.addEventListener("focus", () => {
    showManagedTooltip(button);
  });
  button.addEventListener("blur", () => {
    hideManagedTooltip();
  });
  button.addEventListener("click", (event) => {
    cancelEvent(event);
    hideManagedTooltip();
    void openDevicePicker(button, host);
  });
  return button;
}

function installManagedButton(sourceButton: HTMLElement, host: Host) {
  if (sourceButton.dataset.spotifyPlusDevicePickerManaged === "true") {
    return;
  }

  const parent = sourceButton.parentElement;
  if (!parent) {
    return;
  }

  const managedButton = createManagedButton(sourceButton, host);
  sourceButton.dataset.spotifyPlusDevicePickerManaged = "true";
  sourceButton.style.display = "none";
  sourceButton.setAttribute("aria-hidden", "true");
  sourceButton.tabIndex = -1;
  parent.insertBefore(managedButton, sourceButton);
}

function installManagedButtons(root: ParentNode, host: Host) {
  for (const button of root.querySelectorAll<HTMLElement>(CONNECT_BUTTON_SELECTOR)) {
    if (!button.matches(CONNECT_PROXY_SELECTOR)) installManagedButton(button, host);
  }
}

function restoreManagedButtons() {
  const sourceButtons = Array.from(
    document.querySelectorAll<HTMLElement>(
      `${CONNECT_BUTTON_SELECTOR}[data-spotify-plus-device-picker-managed="true"]`
    )
  );

  for (const sourceButton of sourceButtons) {
    const proxyButton = sourceButton.previousElementSibling;
    if (proxyButton instanceof HTMLElement && proxyButton.matches(CONNECT_PROXY_SELECTOR)) {
      if (managedTooltipButton === proxyButton) {
        hideManagedTooltip();
      }
      proxyButton.remove();
    }

    sourceButton.style.display = "";
    sourceButton.removeAttribute("aria-hidden");
    sourceButton.removeAttribute("data-spotify-plus-device-picker-managed");
    sourceButton.tabIndex = 0;
  }
}

function positionPopup() {
  if (!popup?.button.isConnected) return;

  const rect = popup.button.getBoundingClientRect();
  const width = 336;
  const popupHeight = popup.root.getBoundingClientRect().height || 320;
  const left = Math.min(
    window.innerWidth - width - 16,
    Math.max(16, rect.left + rect.width / 2 - width / 2)
  );
  const top = Math.max(16, rect.top - popupHeight - 14);

  popup.root.style.left = `${left}px`;
  popup.root.style.top = `${top}px`;
}

export function closeDevicePicker() {
  if (!popup) return;
  const { root, contents, timer, button } = popup;
  popup = undefined;
  window.clearInterval(timer);
  contents.unmount();
  root.remove();
  if (button.isConnected) setButtonOpenState(button, false);
}

function syncDevicePickerMode(host: Host, observer: MutationObserver) {
  observer.disconnect();
  watching = isEnabled();
  if (watching) {
    hideConnectSidebar();
    installManagedButtons(document, host);
    observer.observe(document.body, { childList: true, subtree: true });
    return;
  }

  closeDevicePicker();
  showConnectSidebar();
  restoreManagedButtons();
}

function createPopupRoot() {
  const root = document.createElement("div");
  root.className = "SpotifyPlusDevicePickerPopover";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Connect to a device");
  root.innerHTML = pickerMarkup;
  return root;
}

async function openDevicePicker(button: HTMLElement, host: Host) {
  if (popup && popup.timer === undefined) return;
  if (popup?.button === button) return closeDevicePicker();

  closeDevicePicker();
  hideConnectSidebar();
  hideConnectTooltips();
  setButtonOpenState(button, true);
  const root = createPopupRoot();
  document.body.appendChild(root);
  const contents = host.mount(root.querySelector<HTMLElement>("[data-device-picker-contents]")!);
  const view: Popup = { root, button, contents };
  popup = view;
  positionPopup();

  // Slow polls can complete out of order, even after a new picker opens.
  let requested = 0;
  let completed = 0;
  const render = createDeviceList(contents, button, () => {
    if (popup === view) closeDevicePicker();
  });

  async function refresh() {
    if (popup !== view) return;
    const request = ++requested;
    try {
      const api = getConnectDevicesApi();
      const result = api && await Promise.all([api.getDevices?.(), api.getActiveDevice?.()]);
      if (popup !== view || request < completed) return;
      completed = request;
      if (result) render(...result);
      if (view.timer === undefined) requestAnimationFrame(positionPopup);
      else positionPopup();
    } catch {
      if (popup !== view || request < completed) return;
      closeDevicePicker();
      if (view.timer === undefined) Spicetify.showNotification?.("Lyssna Lyrics: failed to open device picker", true);
    }
  }

  await refresh();
  if (popup === view) view.timer = window.setInterval(refresh, 2500);
}

function onDocumentClick(event: MouseEvent, host: Host) {
  // Settings can change outside this controller. Avoid selectors while disabled
  // and avoid a storage read on ordinary clicks while watching.
  if (!watching && !isEnabled()) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  const hit = target instanceof Element && target.closest(CONNECT_TARGET_SELECTOR);
  if (!hit && !popup) return;
  if (watching && !isEnabled()) return;

  const button = hit && (hit.closest<HTMLElement>(CONNECT_PROXY_SELECTOR) ?? document.querySelector<HTMLElement>(CONNECT_PROXY_SELECTOR));
  if (button) {
    cancelEvent(event);
    void openDevicePicker(button, host);
  } else if (popup && !popup.root.contains(target)) {
    closeDevicePicker();
  }
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === "Escape" && popup) {
    closeDevicePicker();
  }
}

function onWindowChanged() {
  positionPopup();
  positionManagedTooltip();
}

export function startDevicePickerController(host: Host) {
  const observer = new MutationObserver((mutations) => {
    let sidebarAdded = false;
    let tooltipAdded = false;
    let previous: Node | undefined;
    let lyrics: Element | null = null;
    for (const { target, addedNodes } of mutations) {
      for (const node of addedNodes) {
        if (!(node instanceof Element)) continue;
        if (target !== previous) {
          previous = target;
          lyrics = ignoredRoot(target, lyrics);
        }
        if (lyrics) break;

        if (node.localName === "button" && node instanceof HTMLElement &&
            node.matches(CONNECT_BUTTON_SELECTOR) && !node.matches(CONNECT_PROXY_SELECTOR)) {
          installManagedButton(node, host);
        }
        sidebarAdded ||= node.localName === "aside" && node.matches(CONNECT_SIDEBAR_SELECTOR);
        if (!node.firstElementChild) continue;
        sidebarAdded ||= !!node.querySelector(CONNECT_SIDEBAR_SELECTOR);
        installManagedButtons(node, host);
        if (popup) tooltipAdded ||= isConnectTooltipRoot(node) || !!node.querySelector("[data-tippy-root]");
      }
    }
    if (sidebarAdded) hideConnectSidebar();
    if (tooltipAdded) hideConnectTooltips();
    if (popup && !popup.button.isConnected) {
      closeDevicePicker();
    }
  });

  syncDevicePickerMode(host, observer);

  document.addEventListener("click", event => onDocumentClick(event, host), true);
  document.addEventListener("keydown", onDocumentKeydown, true);
  window.addEventListener("resize", onWindowChanged);
  window.addEventListener("scroll", onWindowChanged, true);
  window.addEventListener(SETTINGS_CHANGED_EVENT, (event) => {
    const key = (event as CustomEvent<{ key?: string }>).detail?.key;
    if (key && key !== "restoreOldDevicePicker") return;
    syncDevicePickerMode(host, observer);
  });
}
