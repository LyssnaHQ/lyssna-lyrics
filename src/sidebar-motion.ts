import { nativeControls } from "./creator/review-sidebar";
import { findNowPlaying } from "./now-playing";

const timing = { duration: 420, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };

function rightPanel(main: HTMLElement) {
  const panel = document.querySelector<HTMLElement>(".lyssna-review-sidebar:not(.floating)") ??
    document.querySelector<HTMLElement>(".Root__right-sidebar:not(.Root__right-sidebar-collapsed)") ??
    document.getElementById("Desktop_PanelContainer_Id") ?? findNowPlaying();
  if (!panel?.offsetWidth) return null;
  // The panel and its resize rail can be siblings in Spotify's grid slot.
  let slot = panel;
  while (slot.parentElement && !slot.parentElement.contains(main) &&
      slot.parentElement !== document.body) slot = slot.parentElement;
  return slot.offsetWidth ? slot : panel;
}

// Spotify unmounts the sidebar before delivering the new grid dimensions.
// Keep a noninteractive visual copy, isolated from Spotify's DOM queries.
// Only copy visible boxes. Never mount another player, iframe or control.
function capturePanel(panel: HTMLElement) {
  const rect = panel.getBoundingClientRect();
  const overlay = document.createElement("div");
  overlay.inert = true;
  overlay.style.cssText = `position:fixed;pointer-events:none;overflow:hidden;z-index:10000;
    top:${rect.top}px;left:${rect.left}px;width:${rect.width}px;height:${rect.height}px;
    background:var(--spice-card,#121212);border-radius:8px`;
  const shadow = overlay.attachShadow({ mode: "closed" });
  function copy(node: Element, parent: ShadowRoot | HTMLElement, origin: DOMRect) {
    if (node.matches("style,script,iframe,link,source")) return;
    const box = node.getBoundingClientRect();
    const css = getComputedStyle(node);
    if (css.display === "none" || css.visibility === "hidden") return;
    if (css.display === "contents") {
      for (const child of node.children) copy(child, parent, origin);
      return;
    }
    if (!box.width || !box.height || box.bottom <= rect.top || box.top >= rect.bottom) return;
    const layer = document.createElement("div");
    layer.style.cssText = `position:absolute;box-sizing:border-box;pointer-events:none;
      left:${box.left - origin.left}px;top:${box.top - origin.top}px;
      width:${box.width}px;height:${box.height}px`;
    for (const key of ["background", "border-radius", "opacity", "color", "font", "letter-spacing",
      "white-space", "text-align", "text-overflow", "overflow", "padding", "z-index"])
      layer.style.setProperty(key, css.getPropertyValue(key));
    parent.append(layer);
    if (node instanceof HTMLImageElement) {
      layer.style.backgroundImage = `url(${JSON.stringify(node.currentSrc || node.src)})`;
      layer.style.backgroundSize = css.objectFit === "contain" ? "contain" : "cover";
      layer.style.backgroundPosition = "center";
      layer.style.backgroundRepeat = "no-repeat";
    } else if (node instanceof HTMLVideoElement || node instanceof HTMLCanvasElement) {
      const frame = document.createElement("canvas");
      frame.width = box.width;
      frame.height = box.height;
      if (node instanceof HTMLCanvasElement || node.readyState >= 2)
        frame.getContext("2d")?.drawImage(node, 0, 0, frame.width, frame.height);
      layer.append(frame);
    } else if (node instanceof SVGSVGElement) {
      const icon = node.cloneNode(true) as SVGSVGElement;
      icon.style.cssText = `width:100%;height:100%;fill:${css.fill};stroke:${css.stroke}`;
      layer.append(icon);
    } else {
      for (const child of (node.shadowRoot ?? node).childNodes) {
        if (child instanceof Element) copy(child, layer, box);
        else if (child.nodeType === Node.TEXT_NODE) layer.append(child.textContent ?? "");
      }
    }
  }
  copy(panel, shadow, rect);
  return overlay;
}

export function animateRightSidebar(main: HTMLElement, enabled: () => boolean) {
  let previous = main.getBoundingClientRect();
  let closing: HTMLElement | undefined;
  let replaying = false;
  let releasing = false;
  let releaseTimer = 0;
  let viewport = window.innerWidth;
  let pending: HTMLElement | undefined;
  let expiry = 0;
  let outgoing: HTMLElement | undefined;
  let animations: Animation[] = [];
  let destination = previous.right;
  let margin = 0;
  const disabled = () => !enabled() || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stop = () => {
    for (const animation of animations) {
      animation.onfinish = null;
      animation.cancel();
    }
    animations = [];
    closing = undefined;
    releasing = false;
    window.clearTimeout(releaseTimer);
    outgoing?.remove();
    outgoing = undefined;
  };
  const closeControl = [
    "[data-testid='PanelHeader_CloseButton'] button", "button[data-testid='PanelHeader_CloseButton']",
    "button.main-nowPlayingView-headerCloseButton", "button[aria-label='Hide Now Playing view' i]",
    "button[aria-label^='Close clipboard']", "button[aria-label^='Close What']",
    "button[data-lyssna-whats-new-active]", "button[aria-label^='Lyssna clipboard'][aria-pressed=true]",
  ].join(",");
  const move = (panel: HTMLElement, from: number, to: number) => {
    const parts = [panel];
    // Some Spotify layouts put the drag target outside the panel wrapper.
    const edge = panel.getBoundingClientRect().left;
    for (const grip of document.querySelectorAll<HTMLElement>(
      '[role="separator"], [data-testid*="resize" i], [class*="ResizeBar"], [class*="resize-bar"], [class*="resizeBar"]')) {
      if (panel.contains(grip) || grip.contains(panel) || parts.some(part => part.contains(grip))) continue;
      const box = grip.getBoundingClientRect();
      if (box.height > 80 && box.width <= 32 && Math.abs(box.right - edge) < 32) parts.push(grip);
    }
    return parts.map(part => part.animate([{ translate: from + "px" }, { translate: to + "px" }], timing));
  };
  const remember = (event: Event) => {
    if (replaying || event.defaultPrevented) return;
    const keyboard = event instanceof KeyboardEvent;
    if (keyboard && event.key !== "Escape") return;
    const button = event.composedPath().find((node): node is HTMLButtonElement =>
      node instanceof HTMLButtonElement && node.matches(nativeControls + "," + closeControl +
        ",button[aria-label*='close' i],button[data-testid='close-button'],button[title='Close']"));
    if (!keyboard && !button) return;
    const panel = rightPanel(main);
    if (!panel || disabled()) return;
    const willClose = button &&
        (button.matches(closeControl) ||
          (button.matches(nativeControls) && (button.matches('[aria-pressed=true],[data-active=true],.main-genericButton-buttonActive') ||
            (button.matches('[data-testid=control-button-npv],[data-restore-focus-key=now_playing_view]') && findNowPlaying()))));
    if (willClose && event.type === "pointerdown") return;
    if (button && willClose && event.type === "click" && event.isTrusted) {
      // Keep the live panel mounted until its trailing edge leaves the window.
      // Hand the original control back to Spotify once, after the slide.
      event.preventDefault();
      event.stopImmediatePropagation();
      pending = undefined;
      const cancelClose = closing === button;
      const edge = main.getBoundingClientRect().right;
      stop();
      const natural = main.getBoundingClientRect();
      const offset = edge - natural.right;
      const distance = panel.offsetWidth;
      const end = cancelClose ? 0 : distance;
      if (!cancelClose) closing = button;
      margin = parseFloat(getComputedStyle(main).marginRight) || 0;
      destination = natural.right;
      animations = [main.animate([
        { marginRight: (margin - offset) + "px" }, { marginRight: (margin - end) + "px" },
      ], timing), ...move(panel, offset, end)];
      for (const animation of animations) animation.effect?.updateTiming({ fill: "forwards" });
      animations[0].onfinish = () => {
        if (!cancelClose && button.isConnected && panel.isConnected) {
          // Hold the last frame until the grid releases its sidebar column.
          releasing = true;
          releaseTimer = window.setTimeout(stop, 500);
          replaying = true;
          try { button.click(); } finally { replaying = false; }
        } else stop();
        previous = main.getBoundingClientRect();
      };
      return;
    }
    if (event.type === "click" && pending) return;
    pending = capturePanel(panel);
    window.clearTimeout(expiry);
    expiry = window.setTimeout(() => { pending = undefined; }, 1800);
  };
  const observer = new ResizeObserver(() => {
    let bounds = main.getBoundingClientRect();
    const resized = viewport !== window.innerWidth || previous.left !== bounds.left;
    const from = previous.right;
    let reversing = false;
    previous = bounds;
    viewport = window.innerWidth;
    if (resized || !bounds.width) return stop();
    if (animations.length) {
      // Ignore our own interpolated widths. A second toggle moves the grid
      // past the slide's destination, so resume from the last painted edge.
      const animatedMargin = parseFloat(getComputedStyle(main).marginRight) || 0;
      if (Math.abs(bounds.right + animatedMargin - margin - destination) < 3) return;
      if (releasing) {
        stop();
        previous = main.getBoundingClientRect();
        return;
      }
      reversing = true;
      stop();
      previous = bounds = main.getBoundingClientRect();
    }
    const space = from - bounds.right;
    if (Math.abs(space) < (reversing ? 3 : 120) || disabled()) return;
    const opening = space > 0;
    const panel = opening ? rightPanel(main) : pending;
    if (opening && (!panel || (!reversing && Math.abs(panel.offsetWidth - space) > 64))) return;
    if (!opening && panel) {
      panel.style.left = (bounds.right - parseFloat(panel.style.width)) + "px";
      outgoing = panel;
      document.body.append(panel);
    }
    pending = undefined;
    destination = bounds.right;
    margin = parseFloat(getComputedStyle(main).marginRight) || 0;
    animations = [main.animate([
      { marginRight: (margin - space) + "px" }, { marginRight: margin + "px" },
    ], timing)];
    const hidden = panel ? panel.offsetWidth : 0;
    if (opening && panel) animations.push(...move(panel, space, 0));
    else if (panel) animations.push(panel.animate([
      { translate: (hidden + space) + "px" },
      { translate: (hidden) + "px" },
    ], timing));
    animations[0].onfinish = () => {
      stop();
      previous = main.getBoundingClientRect();
    };
  });
  observer.observe(main);
  window.addEventListener("pointerdown", remember, true);
  window.addEventListener("click", remember, true);
  window.addEventListener("keydown", remember, true);
  return () => {
    observer.disconnect();
    window.removeEventListener("pointerdown", remember, true);
    window.removeEventListener("click", remember, true);
    window.removeEventListener("keydown", remember, true);
    window.clearTimeout(expiry);
    stop();
  };
}
