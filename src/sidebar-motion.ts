import { findSidebarLayout, nativeControls } from "./creator/review-sidebar";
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

function animateRightSidebar(main: HTMLElement) {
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
  let releaseFrame = 0;
  const stop = () => {
    for (const animation of animations) {
      animation.onfinish = null;
      animation.cancel();
    }
    animations = [];
    closing = undefined;
    releasing = false;
    window.clearTimeout(releaseTimer);
    window.cancelAnimationFrame(releaseFrame);
    outgoing?.remove();
    outgoing = undefined;
  };
  const closeControl = [
    "[data-testid='PanelHeader_CloseButton'] button", "button[data-testid='PanelHeader_CloseButton']",
    "button.main-nowPlayingView-headerCloseButton", "button[aria-label='Hide Now Playing view' i]",
    "button[aria-label^='Close clipboard']", "button[aria-label^='Close What']",
    "button[data-lyssna-whats-new-active]", "button[aria-label^='Lyssna clipboard'][aria-pressed=true]",
  ].join(",");
  // Resize the actual grid tracks. Moving only the inner route leaves a
  // black, clipped column between Spotify's main slot and the sidebar.
  const move = (panel: HTMLElement | null, from: number, to: number) => {
    const placement = findSidebarLayout(main);
    const slot = placement?.mainSlot ?? main;
    const grid = placement?.layout;
    const tracks = grid && getComputedStyle(grid).gridTemplateColumns.split(/\s+/);
    const live = panel && panel !== outgoing;
    if (grid && tracks?.length === 3 && tracks.every(track => track.endsWith("px")) &&
        (!live || panel.parentElement === grid)) {
      const center = parseFloat(tracks[1]);
      const right = parseFloat(tracks[2]);
      const columns = (shift: number) => ({
        gridTemplateColumns: [tracks[0], (center + shift) + "px", Math.max(0, right - shift) + "px"].join(" "),
      });
      const width = live ? getComputedStyle(panel).width : "";
      const slides = [grid.animate([columns(from), columns(to)], timing)];
      if (live) {
        // Keep the sidebar content full size as its grid track slides offscreen.
        const fixed = { width, minWidth: width, maxWidth: width, justifySelf: "start" };
        slides.push(panel.animate([fixed, fixed], timing));
      }
      return slides;
    }
    // Custom layouts can wrap the main route inside a clipping element.
    const width = parseFloat(getComputedStyle(slot).width);
    const size = (shift: number) => ({ width: (width + shift) + "px", maxWidth: (width + shift) + "px" });
    const slides = [slot.animate([size(from), size(to)], timing)];
    if (live) slides.push(panel.animate([{ translate: from + "px" }, { translate: to + "px" }], timing));
    return slides;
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
    if (!panel) return;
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
      // Include the outer gutter and the resize rail to the left of the panel.
      // Using panel width alone leaves the rounded corner in the viewport.
      const distance = Math.ceil(window.innerWidth - natural.right);
      const end = cancelClose ? 0 : distance;
      if (!cancelClose) closing = button;
      animations = move(panel, offset, end);
      for (const animation of animations) animation.effect?.updateTiming({ fill: "forwards" });
      animations[0].onfinish = () => {
        if (!cancelClose && button.isConnected && panel.isConnected) {
          // Hold the last frame until the grid releases its sidebar column.
          releasing = true;
          const release = () => {
            if (!releasing) return;
            if (!panel.isConnected || !panel.offsetWidth || rightPanel(main) !== panel ||
                panel.matches(".Root__right-sidebar-collapsed")) {
              stop();
              previous = main.getBoundingClientRect();
            } else releaseFrame = window.requestAnimationFrame(release);
          };
          releaseFrame = window.requestAnimationFrame(release);
          releaseTimer = window.setTimeout(() => {
            stop();
            previous = main.getBoundingClientRect();
          }, 1800);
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
    const bounds = main.getBoundingClientRect();
    const resized = viewport !== window.innerWidth || previous.left !== bounds.left;
    const from = previous.right;
    previous = bounds;
    viewport = window.innerWidth;
    if (resized || !bounds.width) return stop();
    if (animations.length) return;
    const space = from - bounds.right;
    if (Math.abs(space) < 120) return;
    const opening = space > 0;
    const panel = opening ? rightPanel(main) : pending;
    if (opening && (!panel || Math.abs(panel.offsetWidth - space) > 64)) return;
    if (!opening && panel) {
      panel.style.left = (bounds.right - parseFloat(panel.style.width)) + "px";
      outgoing = panel;
      document.body.append(panel);
    }
    pending = undefined;
    animations = move(panel ?? null, space, 0);
    const hidden = panel ? Math.ceil(window.innerWidth - panel.getBoundingClientRect().left) : 0;
    if (!opening && panel) animations.push(panel.animate([
      { translate: (panel.offsetWidth + space) + "px" },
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

// Only listen to Spotify input while slides can run. Host sync also covers
// an initially missing main view and replacements during navigation.
export function sidebarMotion(mainView: () => HTMLElement | null) {
  let reduced: MediaQueryList | undefined;
  let main: HTMLElement | null = null;
  let stop: (() => void) | undefined;

  function sync() {
    if (!reduced || main?.isConnected || reduced.matches) return;
    stop?.();
    main = mainView();
    stop = main ? animateRightSidebar(main) : undefined;
  }

  function reset() {
    stop?.();
    stop = undefined;
    main = null;
    sync();
  }

  function setEnabled(enabled: boolean) {
    if (!!reduced === enabled) return;
    reduced?.removeEventListener("change", reset);
    reduced = enabled ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
    reduced?.addEventListener("change", reset);
    reset();
  }

  return { sync, setEnabled };
}
