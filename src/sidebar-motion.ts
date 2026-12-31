import { findSidebarLayout, nativeControls } from "./creator/review-sidebar";
import { resetFailedPeekClose } from "./enhancements/features/disablePeek";
import { findNowPlaying } from "./now-playing";
import { cancelImmediateEvent, listen } from "./listen";
import { capturePanel } from "./sidebar-snapshot";

const timing = { duration: 340, easing: "cubic-bezier(0.3, 0.4, 0.3, 1)", fill: "forwards" } as const;

function remainingTiming(travel: number, distance: number) {
  const fraction = Math.min(1, Math.abs(travel) / Math.max(1, Math.abs(distance)));
  return { ...timing, duration: timing.duration * Math.sqrt(fraction) };
}

const closeControl = [
  "[data-testid='PanelHeader_CloseButton'] button", "button[data-testid='PanelHeader_CloseButton']",
  "button.main-nowPlayingView-headerCloseButton", "button[aria-label='Hide Now Playing view' i]",
  "button[aria-label^='Close clipboard']", "button[aria-label^='Close What']",
  "button[data-lyssna-whats-new-active]", "button[aria-label^='Lyssna clipboard'][aria-pressed=true]",
].join(",");
const controls = nativeControls + "," + closeControl +
  ",button[aria-label*='close' i],button[data-testid='close-button'],button[title='Close']";

function closesPanel(button: HTMLButtonElement) {
  return button.matches(closeControl) || (button.matches(nativeControls) &&
    (button.matches('[aria-pressed=true],[data-active=true],.main-genericButton-buttonActive') ||
      (button.matches('[data-testid=control-button-npv],[data-restore-focus-key=now_playing_view]') && findNowPlaying())));
}

function rightPanel(main: HTMLElement) {
  const panel = document.querySelector<HTMLElement>(".lyssna-review-sidebar:not(.floating)") ??
    document.querySelector<HTMLElement>(".Root__right-sidebar:not(.Root__right-sidebar-collapsed)") ??
    document.getElementById("Desktop_PanelContainer_Id") ?? findNowPlaying();
  if (!panel?.offsetWidth || panel.querySelector(".Root__right-sidebar-peek.Root__right-sidebar-collapsed")) return null;
  // The panel and its resize rail can be siblings in Spotify's grid slot.
  let slot = panel;
  while (slot.parentElement && !slot.parentElement.contains(main) &&
      slot.parentElement !== document.body) slot = slot.parentElement;
  return slot.offsetWidth ? slot : panel;
}

// Both Spotify bars span the whole grid. Changing its column total, even
// by one gap, moves the controls. Only resize the main grid item.
function slide(
  main: HTMLElement, from: number, to: number, options: KeyframeAnimationOptions,
  panel?: HTMLElement, snapshot?: Snapshot,
) {
  const placement = findSidebarLayout(main);
  const slot = placement?.mainSlot ?? main;
  const zoom = slot.currentCSSZoom || 1;
  const width = parseFloat(getComputedStyle(slot).width);
  // A percentage keeps the live grid item's intrinsic track size unchanged.
  // Limit growth during the handoff even when the viewport changes size.
  const viewport = window.innerWidth;
  const moving = panel ?? snapshot?.layer;
  const edge = moving?.getBoundingClientRect();
  const scale = moving?.currentCSSZoom || 1;
  const size = (shift: number) => {
    const maxWidth = `calc(${100 / zoom}vw - ${(viewport - shift) / zoom - width}px)`;
    return panel ? { width: `calc(100% + ${shift / zoom}px)`, maxWidth } : { maxWidth };
  };
  const effects = [slot.animate([size(from), size(to)], options)];
  if (panel && placement) {
    const crop = { overflowX: "clip" };
    effects.push(placement.layout.animate([crop, crop], options));
  }
  if (moving && edge) {
    // Chromium snaps each edge to a device pixel when it paints a layer.
    // Clip any fraction left over so the panel stays out of the gutter.
    const pixels = window.devicePixelRatio;
    const paintedWidth = (Math.round(edge.right * pixels) - Math.round(edge.left * pixels)) / pixels;
    // Rounding a CSS pixel before rasterization can also cost half the
    // difference between a CSS and a device pixel on a scaled display.
    const extra = Math.max(0, edge.width - paintedWidth, 0.5 - 0.5 / pixels);
    const position = (shift: number) => ({
      translate: shift / scale + "px",
      clipPath: `inset(-100% ${Math.max(0, shift + extra) / scale}px -100% -100%)`,
    });
    const start = snapshot ? snapshot.offset : from;
    effects.push(moving.animate([position(start), position(start + to - from)], options));
  }
  return effects;
}

type Snapshot = {
  layer: HTMLElement;
  button?: HTMLButtonElement;
  offset: number;
};

type Motion = {
  effects: Animation[];
  origin: number;
  from: number;
  to: number;
  panel?: HTMLElement;
  button?: HTMLButtonElement;
  copy?: HTMLElement;
  releasing?: boolean;
};

function animateRightSidebar(main: HTMLElement) {
  const grid = findSidebarLayout(main)?.layout;
  const resize = new ResizeObserver(checkLayout);
  const changes = new MutationObserver(onChange);
  let native: Element | null = null;
  let previous = main.getBoundingClientRect();
  let viewport = window.innerWidth;
  let closedRight: number | undefined;
  let motion: Motion | undefined;
  let pending: Snapshot | undefined;
  let expiry = 0;
  let checkFrame = 0;
  let releaseTimer = 0;

  function stop() {
    resize.disconnect();
    window.clearTimeout(releaseTimer);
    window.cancelAnimationFrame(checkFrame);
    checkFrame = 0;
    if (!motion) return;
    for (const effect of motion.effects) {
      effect.onfinish = null;
      effect.cancel();
    }
    motion.copy?.remove();
    motion = undefined;
  }

  function settle() {
    stop();
    previous = main.getBoundingClientRect();
    resize.observe(main);
  }

  function sendClose() {
    if (!motion?.button) return false;
    const { button, panel } = motion;
    motion.button = undefined;
    if (!button.isConnected || !panel?.isConnected || !closesPanel(button) || rightPanel(main) !== panel) return false;
    motion.releasing = true;
    button.click();
    return true;
  }

  function finish() {
    const button = motion?.button;
    const panel = motion?.panel;
    if (!button || !panel || !sendClose()) return settle();
    if (!motion) return;
    motion.effects[0].onfinish = null;
    // Wait for the host's actual removal or collapse. Some wrappers stay
    // mounted. A missed click must never leave the last frame pinned.
    resize.observe(panel);
    scheduleLayout();
    releaseTimer = window.setTimeout(() => {
      if (!main.isConnected || rightPanel(main) !== panel) return settle();
      resetFailedPeekClose(button);
      slideLive(button, panel, true);
    }, 1800);
  }

  function slideLive(button: HTMLButtonElement, panel: HTMLElement, reverse: boolean) {
    pending = undefined;
    const current = main.getBoundingClientRect();
    const moving = !!motion;
    stop();
    const origin = moving ? main.getBoundingClientRect().right : current.right;
    const from = current.right - origin;
    const right = panel.getBoundingClientRect().right;
    const target = closedRight && Math.abs(closedRight - right) <= 64 ? closedRight : right;
    const distance = Math.max(0, target - origin);
    const to = reverse ? 0 : distance;
    const effects = slide(main, from, to, remainingTiming(to - from, distance), panel);
    motion = { effects, origin, from, to, panel, button: reverse ? undefined : button };
    effects[0].onfinish = finish;
  }

  function remember(event: Event) {
    if (event.defaultPrevented || (motion?.releasing && !event.isTrusted)) return;
    const keyboard = event instanceof KeyboardEvent;
    if (keyboard && event.key !== "Escape") return;
    const button = keyboard ? undefined : event.composedPath().find((node): node is HTMLButtonElement =>
      node instanceof HTMLButtonElement && node.matches(controls));
    if (!keyboard && !button) return;
    if (motion?.releasing) {
      if (event.type === "click" && button?.matches(nativeControls) &&
          motion.panel && rightPanel(main) === motion.panel) slideLive(button, motion.panel, true);
      return;
    }
    if (event.type !== "pointerdown" && !native?.hasAttribute("data-spotify-plus-peek-hidden")) scheduleLayout();
    const panel = rightPanel(main);
    if (!panel) return;
    if (button?.matches(nativeControls)) {
      // The review controller needs the original trusted click to hand off to Spotify.
      if (panel.classList.contains("lyssna-review-sidebar")) return;
      if (motion?.button && motion.button !== button) {
        if (event.type === "click") slideLive(motion.button, panel, true);
        return;
      }
    }
    if (button && closesPanel(button)) {
      if (event.type === "pointerdown") return;
      // With an unknown collapsed width, let the host reveal that width first.
      if (event.isTrusted && (closedRight !== undefined || panel.hasAttribute("data-spotify-plus-peek-hidden"))) {
        cancelImmediateEvent(event);
        slideLive(button, panel, motion?.button === button);
        return;
      }
    }
    if (event.type === "click" && pending && pending.button === button) return;
    const offset = motion?.panel === panel ? main.getBoundingClientRect().right - motion.origin : 0;
    pending = { layer: capturePanel(panel, offset), offset, button };
    window.clearTimeout(expiry);
    expiry = window.setTimeout(() => { pending = undefined; }, 1800);
  }

  function checkLayout() {
    window.cancelAnimationFrame(checkFrame);
    checkFrame = 0;
    if (viewport !== window.innerWidth) {
      viewport = window.innerWidth;
      closedRight = undefined;
      if (!motion?.releasing) {
        if (motion?.button && main.isConnected) finish();
        else settle();
      }
      return;
    }
    if (motion?.releasing) {
      if (!motion.panel?.isConnected || rightPanel(main) !== motion.panel) settle();
      return;
    }
    let from = previous.right;
    const interrupted = motion;
    if (interrupted) {
      if ((rightPanel(main) ?? undefined) === interrupted.panel) return;
      // The new grid can already have replaced the visible panel. Recover
      // the edge from the eased animation time before removing the copy.
      const progress = interrupted.effects[0].effect?.getComputedTiming().progress ?? 0;
      const offset = interrupted.from + (interrupted.to - interrupted.from) * progress;
      from = interrupted.origin + offset;
      if (pending) pending.offset = offset;
      stop();
      resize.observe(main);
    }
    const bounds = main.getBoundingClientRect();
    const resized = previous.left !== bounds.left;
    previous = bounds;
    if (resized || !bounds.width) {
      closedRight = undefined;
      return;
    }
    const space = from - bounds.right;
    if (Math.abs(space) < (interrupted ? 1 : 120)) return;
    const opening = space > 0;
    const panel = opening ? rightPanel(main) ?? undefined : undefined;
    if (opening && (!panel || (!interrupted && Math.abs(panel.getBoundingClientRect().width - space) > 64))) return;
    closedRight = opening ? interrupted?.origin ?? from : bounds.right;
    const snapshot = opening ? undefined : pending;
    pending = undefined;
    resize.disconnect();
    if (snapshot) document.body.append(snapshot.layer);
    const options = interrupted ? remainingTiming(space, interrupted.origin - bounds.right) : timing;
    const effects = slide(main, space, 0, options, panel, snapshot);
    motion = { effects, panel, origin: bounds.right, from: space, to: 0, copy: snapshot?.layer };
    effects[0].onfinish = settle;
  }

  function scheduleLayout() {
    if (!checkFrame) checkFrame = window.requestAnimationFrame(checkLayout);
  }

  function onChange(records: MutationRecord[]) {
    if (records.some(record => record.type === "childList")) watchPanel();
    if (records.some(record => record.type === "attributes")) checkLayout();
    else scheduleLayout();
  }

  function watchPanel() {
    if (!grid) return;
    changes.disconnect();
    changes.observe(grid, { childList: true });
    native = grid.querySelector(".Root__right-sidebar");
    if (native) changes.observe(native, { attributeFilter: ["data-spotify-plus-peek-hidden"] });
  }

  watchPanel();
  resize.observe(main);
  const detach = [
    listen(window, "resize", checkLayout),
    listen(window, "pointerdown", remember, true),
    listen(window, "click", remember, true),
    listen(window, "keydown", remember, true),
  ];
  return () => {
    changes.disconnect();
    for (const remove of detach) remove();
    window.clearTimeout(expiry);
    if (main.isConnected) sendClose();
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
