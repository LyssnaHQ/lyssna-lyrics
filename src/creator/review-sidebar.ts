import { focusWithoutScroll } from "../focus";
import { cancelEvent, preventDefault } from "../listen";
import { readLocal, writeLocal } from "../local-storage";
import type { Host } from "../host";
import { diagnosticLoggingEnabled, logDiagnostic } from "../diagnostics";

const restoreKeys = [
  "now_playing_view", "queue", "buddy_feed", "device_picker", "dodo_device_picker",
  "birdhouse", "messaging", "edit_transition",
];
export const nativeControls = `button:is(
  [data-testid=control-button-npv], [data-testid=control-button-queue], [data-testid=cover-art-button],
  ${restoreKeys.map(key => `[data-restore-focus-key=${key}]`).join(",")},
  [aria-label="Friend Activity" i], [aria-label="Connect to a device" i],
  [aria-label="Show Now Playing view" i], [data-spotify-plus-disable-peek=true]
)`;

const panelSelector = 'aside[aria-label], #Desktop_PanelContainer_Id, [role="complementary"][aria-label]';
const nativeCloseGraceMs = 1000;
const panelKinds = new Set([
  "disabled", ...restoreKeys, "desktop_panelcontainer_id", "friend_activity", "connect",
]);

export function reviewPanelKind(value?: string) {
  if (!value) return "none";
  const kind = value.toLowerCase().replaceAll(" ", "_");
  return panelKinds.has(kind) ? kind : "other";
}

export function isSidebarPanelAvailable(panel: Element) {
  // The nested lyrics preview also uses an aside with an accessible name.
  return !panel.closest('[hidden], [inert], [aria-hidden="true"], .Root__right-sidebar-collapsed, [data-spotify-plus-peek-hidden="true"], .lyssna-now-playing-card');
}

function activePanel(sidebar: HTMLElement | null) {
  // Read Spotify's panel state from its markup even while Review covers the native slot.
  if (!sidebar || !isSidebarPanelAvailable(sidebar)) return;
  if (sidebar.matches(panelSelector)) return sidebar;
  for (const panel of sidebar.querySelectorAll<HTMLElement>(panelSelector)) {
    if (isSidebarPanelAvailable(panel)) return panel;
  }
}

export function nativePanelState(sidebar: HTMLElement | null, readPanel: Host["rightSidebarPanel"]) {
  const native = readPanel() || undefined;
  const panel = native ? undefined : activePanel(sidebar);
  const active = native === "disabled" ? undefined : native ?? panel?.getAttribute("aria-label") ?? panel?.id;
  return { native, active };
}

export function watchNativeSidebar(readPanel: Host["rightSidebarPanel"], close: () => void) {
  let sidebar: HTMLElement | null = null;
  let previous: string | undefined;
  let previousNative: string | undefined;
  let initial = true;
  const graceEnds = performance.now() + nativeCloseGraceMs;
  const check = (slotChanged = false) => {
    const { native, active } = nativePanelState(sidebar, readPanel);
    // Queue can briefly restore Now Playing during the handoff to Review.
    const settling = performance.now() < graceEnds;
    const opened = !initial && !settling && active && active !== previous && (!slotChanged || native !== undefined);
    if (initial || slotChanged || active !== previous || native !== previousNative) {
      logDiagnostic?.("review", "native-state", {
        previous: reviewPanelKind(previous), native: reviewPanelKind(native), active: reviewPanelKind(active),
        source: native === undefined ? "markup" : "spotify", slotChanged, hasSlot: !!sidebar,
        settling, closesReview: !!opened,
      });
    }
    previousNative = native;
    previous = active;
    initial = false;
    if (opened) close();
  };
  const observer = new MutationObserver(() => check());
  const choosePanel = (event: MouseEvent) => {
    const logging = diagnosticLoggingEnabled();
    if (!logging && (!event.isTrusted || event.defaultPrevented)) return;
    const target = event.composedPath()[0];
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>(nativeControls);
    if (!button) return;
    const control = !logging ? undefined : button.dataset.testid === "cover-art-button" ? "cover-art"
      : button.dataset.testid === "control-button-npv" ? "now-playing"
      : button.dataset.testid === "control-button-queue" ? "queue"
      : reviewPanelKind(button.dataset.restoreFocusKey);
    const ignored = !event.isTrusted ? "synthetic" : event.defaultPrevented ? "already-prevented"
      : button.disabled || button.getAttribute("aria-disabled") === "true" ? "disabled"
      : button.dataset.spotifyPlusDevicePickerProxy === "true" ? "device-picker-proxy" : undefined;
    if (ignored) {
      if (logging) logDiagnostic?.("review", "native-control", { control, result: ignored });
      return;
    }
    const native = readPanel();
    const panel = native === "disabled" ? undefined : activePanel(sidebar);
    const coverOpensCurrentPanel = button.dataset.testid === "cover-art-button" &&
      (panel?.matches('.NowPlayingView, [aria-label="Now playing view" i]') ||
        panel?.querySelector('[data-testid="NPV_Panel_OpenDiv"]'));
    // If this toggle already owns the hidden native slot, reveal it without toggling it off.
    const revealCurrent = !!panel && (coverOpensCurrentPanel || button.matches('[aria-pressed="true"], [data-active="true"]'));
    if (revealCurrent) {
      cancelEvent(event);
    }
    if (logging) logDiagnostic?.("review", "native-control", {
      control, active: reviewPanelKind(native), result: revealCurrent ? "reveal-current" : "yield",
    });
    close();
  };
  window.addEventListener("click", choosePanel, true);
  return {
    sync(next: HTMLElement | null) {
      const slotChanged = sidebar !== next;
      if (slotChanged) {
        observer.disconnect();
        sidebar = next;
        if (sidebar) observer.observe(sidebar, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["class", "aria-label", "aria-hidden", "inert", "hidden", "data-spotify-plus-peek-hidden"],
        });
      }
      check(slotChanged);
    },
    dispose() {
      observer.disconnect();
      window.removeEventListener("click", choosePanel, true);
    },
  };
}

export function findSidebarLayout(main: HTMLElement | null) {
  let item = main;
  while (item) {
    const parent = item.parentElement;
    if (!parent || parent === document.body) return;
    if (parent.classList.contains("Root__top-container")) return { layout: parent, mainSlot: item };
    const style = getComputedStyle(parent);
    if (style.display.includes("grid")) {
      const areas = style.gridTemplateAreas.split(/[\s"]+/u);
      if (areas.includes("main-view") && areas.includes("right-sidebar")) return { layout: parent, mainSlot: item };
    }
    item = parent;
  }
}

export function placeReviewSidebar(container: HTMLElement) {
  const mainAttribute = "data-lyssna-review-main";
  const sidebarAttribute = "data-lyssna-review-native";
  let main: HTMLElement | null = null;
  let parent: HTMLElement | null = null;
  let layout: HTMLElement | null = null;
  let mainSlot: HTMLElement | null = null;
  let sidebar: HTMLElement | null = null;
  let childCount = -1;
  let lastPlacement: string | undefined;
  let measureFrame = 0;

  function findNativeSlot(grid: HTMLElement) {
    const direct = grid.querySelector<HTMLElement>(":scope > .Root__right-sidebar");
    if (direct) return direct;
    for (const child of grid.children) {
      if (!(child instanceof HTMLElement) || child === mainSlot || child === container) continue;
      if (child.querySelector(".Root__right-sidebar") || getComputedStyle(child).gridRowStart === "right-sidebar") return child;
    }
    return null;
  }

  function setSidebar(next: HTMLElement | null) {
    if (sidebar === next) return;
    sidebar?.removeAttribute(sidebarAttribute);
    sidebar = next;
    sidebar?.setAttribute(sidebarAttribute, "");
  }

  return {
    sync(nextMain: HTMLElement | null, force = false) {
      const nextParent = nextMain?.parentElement ?? null;
      if (force || main !== nextMain || parent !== nextParent ||
        (layout && (mainSlot?.parentElement !== layout || !mainSlot.contains(nextMain)))) {
        main = nextMain;
        parent = nextParent;
        const { layout: nextLayout, mainSlot: nextMainSlot } = findSidebarLayout(main) ?? { layout: null, mainSlot: null };
        if (layout !== nextLayout || mainSlot !== nextMainSlot) {
          mainSlot?.removeAttribute(mainAttribute);
          setSidebar(null);
          layout = nextLayout;
          mainSlot = nextMainSlot;
          mainSlot?.setAttribute(mainAttribute, "");
        }
        childCount = -1;
      }

      const floating = !layout;
      container.classList.toggle("floating", floating);
      const target = layout ?? document.body;
      if (container.parentElement !== target) target.append(container);
      if (layout && (layout.childElementCount !== childCount || (sidebar && sidebar.parentElement !== layout))) {
        childCount = layout.childElementCount;
        setSidebar(findNativeSlot(layout));
      }
      const native = sidebar ?? document.querySelector<HTMLElement>(".Root__right-sidebar");
      if (!diagnosticLoggingEnabled()) {
        lastPlacement = undefined;
        return { floating, sidebar: native };
      }
      const mode = floating ? "floating" : layout?.classList.contains("Root__top-container") ? "spotify-grid" : "named-grid";
      const wrappedMain = !!mainSlot && mainSlot !== main;
      const snapshot = `${mode}:${!!main}:${wrappedMain}:${!!sidebar}:${!!native}`;
      if (snapshot !== lastPlacement) {
        lastPlacement = snapshot;
        logDiagnostic?.("review", "placement", {
          mode, mainFound: !!main, wrappedMain, nativeSlot: !!sidebar, nativePanelFound: !!native,
          viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
        });
        window.cancelAnimationFrame(measureFrame);
        measureFrame = window.requestAnimationFrame(() => {
          measureFrame = 0;
          if (!diagnosticLoggingEnabled()) return;
          const bounds = container.getBoundingClientRect();
          const mainBounds = (mainSlot ?? main)?.getBoundingClientRect();
          const overlap = mainBounds && Math.max(0, Math.min(mainBounds.right, bounds.right) - Math.max(mainBounds.left, bounds.left));
          logDiagnostic?.("review", "layout", {
            mode, panelWidth: Math.round(bounds.width), panelHeight: Math.round(bounds.height),
            mainWidth: mainBounds && Math.round(mainBounds.width), overlap: overlap === undefined ? undefined : Math.round(overlap),
          });
        });
      }
      return { floating, sidebar: native };
    },
    dispose() {
      window.cancelAnimationFrame(measureFrame);
      mainSlot?.removeAttribute(mainAttribute);
      setSidebar(null);
    },
  };
}

const reviewWidthKey = "lyssna-lyrics.review-sidebar-width";
const minReviewWidth = 230;
const maxReviewWidth = 600;
const minSpotifyWidth = 280;
const maxSpotifyWidth = 420;

export function resizeReviewSidebar(sidebar: HTMLElement, panelId: string, spotifyWidth: Host["rightSidebarWidth"], label: string) {
  const handle = document.createElement("div");
  handle.className = "review-resize-handle";
  handle.tabIndex = 0;
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-label", label);
  handle.setAttribute("aria-orientation", "vertical");
  handle.setAttribute("aria-controls", panelId);

  let floating = false;
  const shared = () => !floating && !!spotifyWidth;
  const readPreference = () => {
    try {
      if (shared()) return spotifyWidth?.read();
      const saved = Number(readLocal(reviewWidthKey));
      return Number.isFinite(saved) && saved > 0 ? saved : undefined;
    } catch { return undefined; }
  };
  let preferred = readPreference();
  let width = 0;
  let min = minReviewWidth;
  let max = maxReviewWidth;
  let drag: { pointerId: number; startX: number; startWidth: number; direction: number; preferred?: number } | undefined;
  const direction = () => getComputedStyle(sidebar).direction === "rtl" ? -1 : 1;
  const fit = (size: number) => Math.round(Math.min(max, Math.max(min, size)));
  const apply = (size: number) => {
    if (width === size) return;
    width = size;
    sidebar.style.setProperty("--lyssna-review-width", `${width}px`);
    handle.setAttribute("aria-valuenow", String(width));
    handle.setAttribute("aria-valuetext", `${width} pixels`);
  };
  const syncWidth = () => {
    const useSpotifyWidth = shared();
    const available = floating ? window.innerWidth - 16 : Math.floor(window.innerWidth * 0.55);
    max = Math.max(1, Math.min(useSpotifyWidth ? maxSpotifyWidth : maxReviewWidth, available));
    min = Math.min(useSpotifyWidth ? minSpotifyWidth : minReviewWidth, max);
    const defaultWidth = floating ? 420 : Math.min(420, window.innerWidth * (useSpotifyWidth ? 0.23 : 0.31));
    handle.setAttribute("aria-valuemin", String(min));
    handle.setAttribute("aria-valuemax", String(max));
    const nextWidth = fit(preferred ?? defaultWidth);
    if (width !== nextWidth)
      logDiagnostic?.("review", "width", { width: nextWidth, shared: useSpotifyWidth, preferred, min, max });
    apply(nextWidth);
  };
  const save = () => {
    if (preferred === undefined) return;
    try {
      if (shared()) spotifyWidth?.save(Math.max(minSpotifyWidth, preferred));
      else writeLocal(reviewWidthKey, String(preferred));
    }
    catch { /* Width still applies to the open panel. */ }
    logDiagnostic?.("review", "width-preference", { width: preferred, shared: shared() });
  };
  const change = (size: number) => {
    const next = fit(size);
    if (next === width) return false;
    preferred = next;
    apply(next);
    return true;
  };

  handle.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary || drag) return;
    preventDefault(event);
    handle.setPointerCapture(event.pointerId);
    focusWithoutScroll(handle);
    drag = { pointerId: event.pointerId, startX: event.clientX, startWidth: width, direction: direction(), preferred };
    handle.dataset.resizing = "";
  });
  handle.addEventListener("pointermove", event => {
    if (drag?.pointerId !== event.pointerId) return;
    change(drag.startWidth + (drag.startX - event.clientX) * drag.direction);
  });
  const finish = (event: PointerEvent) => {
    if (drag?.pointerId !== event.pointerId) return;
    if (event.type === "pointercancel") {
      preferred = drag.preferred;
      syncWidth();
    } else {
      if (event.type === "pointerup") change(drag.startWidth + (drag.startX - event.clientX) * drag.direction);
      if (preferred !== drag.preferred) save();
    }
    drag = undefined;
    delete handle.dataset.resizing;
  };
  handle.addEventListener("pointerup", finish);
  handle.addEventListener("pointercancel", finish);
  handle.addEventListener("lostpointercapture", finish);
  handle.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    switch (event.key) {
      case "ArrowLeft": next = width + 16 * direction(); break;
      case "ArrowRight": next = width - 16 * direction(); break;
      case "Home": next = min; break;
      case "End": next = max; break;
      default: return;
    }
    cancelEvent(event);
    if (change(next)) save();
  });
  window.addEventListener("resize", syncWidth);
  syncWidth();

  return {
    handle,
    place(nextFloating: boolean) {
      if (floating === nextFloating) return;
      floating = nextFloating;
      preferred = readPreference();
      syncWidth();
    },
    dispose() {
      window.removeEventListener("resize", syncWidth);
      if (drag) save();
    },
  };
}
