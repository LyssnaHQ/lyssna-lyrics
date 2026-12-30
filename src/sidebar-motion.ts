import { nativeControls } from "./creator/review-sidebar";
import { findNowPlaying } from "./now-playing";

const timing = { duration: 420, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };

function rightPanel() {
  const panel = document.querySelector<HTMLElement>(".lyssna-review-sidebar:not(.floating)") ??
    document.querySelector<HTMLElement>(".Root__right-sidebar:not(.Root__right-sidebar-collapsed)") ??
    document.getElementById("Desktop_PanelContainer_Id") ?? findNowPlaying();
  return panel?.offsetWidth ? panel : null;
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

export function animateRightSidebar(main: HTMLElement, reduceMotion: () => boolean) {
  let previous = main.getBoundingClientRect();
  let viewport = window.innerWidth;
  let pending: HTMLElement | undefined;
  let expiry = 0;
  let outgoing: HTMLElement | undefined;
  let animations: Animation[] = [];
  let destination = previous.right;
  let margin = 0;
  const disabled = () => reduceMotion() || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stop = () => {
    for (const animation of animations) {
      animation.onfinish = null;
      animation.cancel();
    }
    animations = [];
    outgoing?.remove();
    outgoing = undefined;
  };
  const remember = (event: Event) => {
    if (event instanceof KeyboardEvent && event.key !== "Escape") return;
    if (event instanceof MouseEvent && !event.composedPath().some(node =>
      node instanceof Element && node.matches(nativeControls + ", button[aria-label*='close' i], [data-lyssna-whats-new-active], [aria-label^='Lyssna clipboard'], [data-testid='close-button'], button[title='Close']"))) return;
    const panel = rightPanel();
    if (!panel || disabled()) return;
    pending = capturePanel(panel);
    window.clearTimeout(expiry);
    expiry = window.setTimeout(() => { pending = undefined; }, 600);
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
      reversing = true;
      stop();
      previous = bounds = main.getBoundingClientRect();
    }
    const space = from - bounds.right;
    if (Math.abs(space) < (reversing ? 3 : 120) || disabled()) return;
    const opening = space > 0;
    const panel = opening ? rightPanel() : pending;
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
    if (panel) animations.push(panel.animate([
      { translate: (opening ? space : hidden + space) + "px" },
      { translate: (opening ? 0 : hidden) + "px" },
    ], timing));
    animations[0].onfinish = () => {
      stop();
      previous = main.getBoundingClientRect();
    };
  });
  observer.observe(main);
  window.addEventListener("click", remember, true);
  window.addEventListener("keydown", remember, true);
  return () => {
    observer.disconnect();
    window.removeEventListener("click", remember, true);
    window.removeEventListener("keydown", remember, true);
    window.clearTimeout(expiry);
    stop();
  };
}
