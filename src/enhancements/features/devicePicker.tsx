import tooltipMarkup from "./device-tooltip-dialog.html?raw";
import pickerMarkup from "./device-picker-dialog.html?raw";
import { cancelEvent, listen } from "../../listen";
import { ignoredRoot } from "../dom";
import { Spicetify } from "../compat";
import type { Host, Root } from "../../host";
import { getConnectDevicesApi } from "../../spotify-connect";
import { createOverlay, positionAbove } from "./device-overlay";
import { createDeviceList } from "./device-list";
import { SETTINGS_CHANGED_EVENT, getSettings } from "../config";

const CONNECT_TOOLTIP_LABEL = "Connect to a device";
const CONNECT_BUTTON_SELECTOR =
  `button[aria-label="${CONNECT_TOOLTIP_LABEL}"], button[data-restore-focus-key="device_picker"]`;
const CONNECT_BAR_TEXT_SELECTOR = ".main-connectBar-connected .main-connectBar-textButton";
const CONNECT_OPEN_ELEMENTS = CONNECT_BUTTON_SELECTOR + ", [data-tippy-root]";
const CONNECT_PROXY_SELECTOR = 'button[data-spotify-plus-device-picker-proxy="true"]';

const CONNECT_TARGET_SELECTOR = CONNECT_PROXY_SELECTOR + ", " + CONNECT_BAR_TEXT_SELECTOR;

type Popup = ReturnType<typeof positionAbove> & {
  contents: Root;
  stopKeys: () => void;
  timer?: number;
};

let watching = false;
let popup: Popup | undefined;
let tooltipRoot: HTMLDivElement | undefined;
let tooltip: ReturnType<typeof positionAbove> | undefined;

function isEnabled() {
  return getSettings().restoreOldDevicePicker;
}

function isConnectTooltip(root: Element) {
  return root.querySelector('[role="tooltip"]')?.textContent?.trim() === CONNECT_TOOLTIP_LABEL;
}

function hideConnectTooltips() {
  for (const root of document.querySelectorAll<HTMLElement>("[data-tippy-root]")) {
    if (root === tooltipRoot || !isConnectTooltip(root)) continue;
    root.style.display = "none";
    window.setTimeout(() => root.remove(), 0);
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
  } else {
    button.setAttribute("aria-label", CONNECT_TOOLTIP_LABEL);
  }
  hideManagedTooltip();
}

function showManagedTooltip(button: HTMLElement) {
  if (button.dataset.spotifyPlusDevicePickerOpen === "true") return;
  if (tooltip?.button === button) return tooltip.position();
  hideManagedTooltip();
  tooltipRoot ??= createOverlay(tooltipMarkup);
  document.body.appendChild(tooltipRoot);
  tooltip = positionAbove(button, tooltipRoot);
}

function hideManagedTooltip() {
  tooltip?.remove();
  tooltip = undefined;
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
  const show = () => showManagedTooltip(button);
  button.addEventListener("mouseover", show);
  button.addEventListener("mouseout", hideManagedTooltip);
  button.addEventListener("focus", show);
  button.addEventListener("blur", hideManagedTooltip);
  button.addEventListener("click", (event) => {
    cancelEvent(event);
    hideManagedTooltip();
    void openDevicePicker(button, host);
  });
  return button;
}

const managed = new Map<HTMLElement, HTMLButtonElement>();

function installManagedButton(source: HTMLElement, host: Host) {
  if (!source.isConnected || managed.has(source) || source.dataset.spotifyPlusDevicePickerManaged === "true" ||
      source.dataset.spotifyPlusDevicePickerProxy === "true") return;
  const proxy = createManagedButton(source, host);
  managed.set(source, proxy);
  source.dataset.spotifyPlusDevicePickerManaged = "true";
  source.before(proxy);
}

// Spotify can move the source or insert siblings between it and our button.
// Never infer ownership from their position or reset unrelated buttons.
function syncManagedButton(proxy: HTMLButtonElement, source: HTMLElement) {
  if (watching && source.isConnected && source.ownerDocument === document) {
    if (proxy.parentElement !== source.parentElement) source.before(proxy);
    return;
  }
  if (tooltip?.button === proxy) hideManagedTooltip();
  proxy.remove();
  source.removeAttribute("data-spotify-plus-device-picker-managed");
  managed.delete(source);
}

function installManagedButtons(root: ParentNode, host: Host) {
  let tooltip = false;
  for (const child of root.querySelectorAll<HTMLElement>(popup ? CONNECT_OPEN_ELEMENTS : CONNECT_BUTTON_SELECTOR)) {
    if (popup && child.hasAttribute("data-tippy-root")) {
      tooltip = true;
      if (!child.matches(CONNECT_BUTTON_SELECTOR)) continue;
    }
    installManagedButton(child, host);
  }
  return tooltip;
}

export function closeDevicePicker() {
  if (!popup) return;
  const { remove, contents, timer, button, stopKeys } = popup;
  popup = undefined;
  stopKeys();
  window.clearInterval(timer);
  contents.unmount();
  remove();
  if (button.isConnected) setButtonOpenState(button, false);
}

function syncDevicePickerMode(host: Host, observer: MutationObserver) {
  observer.disconnect();
  watching = isEnabled();
  // Let CSS hide the native controls without changing their tab order or inline styles.
  document.documentElement.classList.toggle("ll-enhancements-restoreOldDevicePicker", watching);
  if (watching) {
    installManagedButtons(document, host);
    observer.observe(document.body, { childList: true, subtree: true });
    return;
  }

  closeDevicePicker();
  hideManagedTooltip();
  tooltipRoot = undefined;
  managed.forEach(syncManagedButton);
}

async function openDevicePicker(button: HTMLElement, host: Host) {
  if (popup && popup.timer === undefined) return;
  if (popup?.button === button) return closeDevicePicker();

  closeDevicePicker();
  hideConnectTooltips();
  setButtonOpenState(button, true);
  const root = createOverlay(pickerMarkup);
  document.body.appendChild(root);
  const contents = host.mount(root.querySelector<HTMLElement>("[data-device-picker-contents]")!);
  const view: Popup = {
    ...positionAbove(button, root, true),
    contents,
    stopKeys: listen(document, "keydown", onDocumentKeydown, true),
  };
  popup = view;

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
      if (view.timer === undefined) requestAnimationFrame(() => view.position());
      else view.position();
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
  if (event.key === "Escape") closeDevicePicker();
}

export function startDevicePickerController(host: Host) {
  const observer = new MutationObserver((mutations) => {
    let tooltipAdded = false;
    let removed = false;
    let previous: Node | undefined;
    let lyrics: Element | null = null;
    for (const record of mutations) {
      removed ||= !!record.removedNodes.length;
      const { target, addedNodes } = record;
      for (const node of addedNodes) {
        if (!(node instanceof Element)) continue;
        // Reject unrelated leaves before looking for a lyrics container.
        const isButton = node.localName === "button" &&
          (node.getAttribute("aria-label") === CONNECT_TOOLTIP_LABEL || node.getAttribute("data-restore-focus-key") === "device_picker");
        if (!node.firstElementChild && !isButton) continue;
        if (target !== previous) {
          previous = target;
          lyrics = ignoredRoot(target, lyrics);
        }
        if (lyrics) break;

        if (isButton && node instanceof HTMLElement) installManagedButton(node, host);
        if (!node.firstElementChild) continue;
        tooltipAdded = installManagedButtons(node, host) || tooltipAdded;
        if (popup) tooltipAdded ||= node.hasAttribute("data-tippy-root") && isConnectTooltip(node);
      }
    }
    if (tooltipAdded) hideConnectTooltips();
    if (removed) managed.forEach(syncManagedButton);
    if (popup && !popup.button.isConnected) {
      closeDevicePicker();
    }
  });

  syncDevicePickerMode(host, observer);

  document.addEventListener("click", event => onDocumentClick(event, host), true);
  window.addEventListener(SETTINGS_CHANGED_EVENT, (event) => {
    const key = (event as CustomEvent<{ key?: string }>).detail?.key;
    if (key && key !== "restoreOldDevicePicker") return;
    syncDevicePickerMode(host, observer);
  });
}
