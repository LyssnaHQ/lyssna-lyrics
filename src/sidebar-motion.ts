import { findSidebarLayout, isSidebarPanelAvailable, nativeControls, nativePanelState } from "./creator/review-sidebar";
import { findElement } from "./enhancements/dom";
import { resetFailedPeekClose } from "./enhancements/features/disablePeek";
import { HIDE_BUTTON_SELECTOR, isNativeButtonAvailable, isNowPlayingOpen, isQueueOpen, preferredPanel } from "./enhancements/features/peek-controls";
import type { Host } from "./host";
import { findNowPlaying } from "./now-playing";
import { cancelImmediateEvent, listen } from "./listen";
import { motionPreference } from "./motion-preference";
import { startSlide, type Slide } from "./sidebar-slide";
import { capturePanel } from "./sidebar-snapshot";

const panelClose = HIDE_BUTTON_SELECTOR + ",button[data-testid=PanelHeader_CloseButton]";
const panelShell = "aside, [role=complementary]";
const reviewPanel = ".lyssna-review-sidebar:not(.floating)";
const reviewToggle = "[data-lyssna-whats-new-active],[aria-label^='Lyssna clipboard'][aria-pressed=true]";
const nowPlayingControl = "[data-testid=control-button-npv],[data-restore-focus-key=now_playing_view]";
const nowPlayingAction = nowPlayingControl + ",[data-testid=cover-art-button]," + panelClose;
const closeControl = [
  panelClose,
  "[aria-label^='Close clipboard']", "[aria-label^='Close What']",
  reviewToggle,
].join(",");
const controls = nativeControls + "," + closeControl +
  ",[aria-label*='close' i],[data-testid=close-button],[title=Close]";

const activeControls = closeControl + "," + nativeControls +
  ":is([aria-pressed=true],[data-active=true],.main-genericButton-buttonActive)";

function closesPanel(button: HTMLButtonElement, panel: HTMLElement) {
  // Queue can keep the old Now Playing DOM mounted during the handoff.
  if (!button.matches(nowPlayingControl)) return button.matches(activeControls);
  if (isQueueOpen()) return false;
  const view = findNowPlaying();
  return view ? panel.contains(view) && isSidebarPanelAvailable(view) : button.matches(activeControls);
}

const hiddenPeek = ".Root__right-sidebar-collapsed, [data-spotify-plus-peek-hidden=true], .Root__right-sidebar-peekContent[aria-hidden=true]";
const slideAttribute = "data-lyssna-sidebar-slide";
const nativeCinema = "[data-cinema-npv-duringEnter], [data-cinema-npv-postEnter], [data-cinema-npv-preExit]";
const minPanelWidth = 120;

function peekHidden(panel: Element) {
  return !!(panel.closest(hiddenPeek) || panel.querySelector(hiddenPeek));
}

function rightPanel(main: HTMLElement, revealing = false) {
  const panel = document.querySelector<HTMLElement>(reviewPanel) ??
    preferredPanel(document, ".Root__right-sidebar:not(.Root__right-sidebar-collapsed)") ??
    document.getElementById("Desktop_PanelContainer_Id") ?? findNowPlaying();
  if (!panel || peekHidden(panel) ||
      !(panel.offsetWidth || (revealing && panel.offsetHeight))) return null;
  // The panel and its resize rail can be siblings in Spotify's grid slot.
  let slot = panel;
  while (slot.parentElement && !slot.parentElement.contains(main) &&
      slot.parentElement !== document.body) slot = slot.parentElement;
  return slot.offsetWidth || (revealing && slot.offsetHeight) ? slot : panel;
}

type Snapshot = {
  layer: HTMLElement;
  panel: HTMLElement;
  content: Element | null;
  button?: HTMLButtonElement;
  origin: number;
};

function snapshotContent(panel: HTMLElement) {
  // Spotify can keep two panels mounted. Neither the hidden one nor our
  // nested lyrics preview owns the slide or its close button.
  const content = findElement(panel, panelShell, isSidebarPanelAvailable);
  if (content) return content;
  for (const child of panel.children) if (isSidebarPanelAvailable(child)) return child;
  return null;
}

type Motion = Slide & {
  owner?: Element | null;
  button?: HTMLButtonElement;
  closing?: ReturnType<typeof nativePanelState>;
  releasing?: boolean;
};

// A replacement may have resized the grid before we hear about it. Read
// the last slide's eased edge without measuring against the incoming slot.
function movingRight(slide: Slide) {
  const progress = slide.effects[0].effect?.getComputedTiming().progress ?? 0;
  return slide.origin + slide.from + (slide.to - slide.from) * progress;
}

function animateRightSidebar(main: HTMLElement, readPanel: Host["rightSidebarPanel"]) {
  const placement = findSidebarLayout(main);
  const grid = placement?.layout;
  const parent = main.parentElement;
  const zoom = () => (placement?.mainSlot ?? main).currentCSSZoom || 1;
  const measure = () => checkLayout();
  const resize = new ResizeObserver(() => {
    motion?.syncWidth();
    if (!motion || motion.releasing) measure();
  });
  const changes = new MutationObserver(onChange);
  const handoff = new MutationObserver(records => {
    if (motion?.panel && records.some(record => record.type === "childList")) watchHandoff(motion.panel);
    scheduleLayout();
  });
  let native: Element | null = null;
  let navigation: Element | null = null;
  let hidden = false;
  let previous = main.getBoundingClientRect();
  let viewport = window.innerWidth;
  let closedRight: number | undefined;
  let motion: Motion | undefined;
  let pending: Snapshot | undefined;
  let expiry = 0;
  let checkFrame = 0;
  let observeFrame = 0;
  let releaseTimer = 0;

  function discardSnapshot() {
    window.clearTimeout(expiry);
    pending = undefined;
  }

  function holdPeek(panel: Element) {
    if (!grid || !native || !panel.contains(native) ||
        !(native.matches(".Root__right-sidebar-peek") ||
          native.querySelector(".Root__right-sidebar-peek, .Root__right-sidebar-peekContent"))) return false;
    grid.setAttribute(slideAttribute, "");
    return true;
  }

  function watchSize() {
    resize.disconnect();
    window.cancelAnimationFrame(observeFrame);
    // ResizeObserver may have started the slide. Switch to its sibling
    // targets on a fresh frame, outside the current resize delivery.
    observeFrame = window.requestAnimationFrame(() => {
      if (!motion) return resize.observe(main);
      if (motion.panel) resize.observe(motion.panel);
      if (navigation) resize.observe(navigation);
    });
  }

  function stop() {
    resize.disconnect();
    window.cancelAnimationFrame(observeFrame);
    handoff.disconnect();
    window.clearTimeout(releaseTimer);
    window.cancelAnimationFrame(checkFrame);
    checkFrame = 0;
    if (!motion) return;
    for (const effect of motion.effects) {
      effect.onfinish = null;
      effect.cancel();
    }
    motion.copy?.remove();
    grid?.removeAttribute(slideAttribute);
    motion = undefined;
  }

  function settle() {
    stop();
    previous = main.getBoundingClientRect();
    watchSize();
  }

  function changedPanel(panel: HTMLElement) {
    const closing = motion?.closing;
    if (!closing?.active) return false;
    const next = nativePanelState(panel, readPanel);
    return !!next.active && next.active !== closing.active && !!next.native === !!closing.native;
  }

  // The outgoing panel can hide a frame before its sibling is revealed.
  // Include both shells and their wrappers, never the list or lyrics rows.
  function watchHandoff(panel: HTMLElement) {
    handoff.disconnect();
    if (!motion?.closing?.active) return;
    const watched = new Set<Element>();
    function watch(shell: Element) {
      for (let node: Element | null = shell; node && !watched.has(node); node = node.parentElement) {
        watched.add(node);
        handoff.observe(node, { childList: true, attributeFilter: ["aria-label", "aria-hidden", "hidden", "inert"] });
        if (node === panel) break;
      }
    }
    for (const shell of panel.querySelectorAll(panelShell))
      if (!shell.closest(".lyssna-now-playing-card")) watch(shell);
    if (!watched.size) watch(snapshotContent(panel) ?? panel);
  }

  function sendClose() {
    if (!motion?.button) return;
    const { button, panel, owner } = motion;
    motion.button = undefined;
    if (!panel?.isConnected || rightPanel(main) !== panel || (owner && !panel.contains(owner)) || changedPanel(panel)) return;
    // The header can re-render during a slide. Only recover a close
    // button in the same panel that received the original click.
    const target = button.isConnected && (!owner || owner.contains(button))
      ? button : findElement(owner ?? undefined, panelClose, isNativeButtonAvailable);
    if (!target || !isNativeButtonAvailable(target) || !closesPanel(target, panel)) return;
    motion.releasing = true;
    target.click();
    return target;
  }

  function finish() {
    const panel = motion?.panel;
    const closing = motion?.button;
    const button = sendClose();
    if (closing && !button && panel?.isConnected && rightPanel(main) === panel) return slideLive(panel);
    if (!button || !panel) return settle();
    if (!motion) return;
    motion.effects[0].onfinish = null;
    // Wait for the host's actual removal or collapse. Some wrappers stay
    // mounted. A missed click must never leave the last frame pinned.
    scheduleLayout();
    releaseTimer = window.setTimeout(() => {
      if (!main.isConnected || !motion?.panel || rightPanel(main) !== motion.panel) return settle();
      resetFailedPeekClose(button);
      slideLive(motion.panel);
    }, 1800);
  }

  function slideLive(panel: HTMLElement, button?: HTMLButtonElement, current = main.getBoundingClientRect().right) {
    discardSnapshot();
    const moving = !!motion;
    stop();
    const origin = holdPeek(panel) || moving ? main.getBoundingClientRect().right : current;
    const from = current - origin;
    const right = panel.getBoundingClientRect().right;
    const target = closedRight !== undefined && Math.abs(closedRight - right) <= 64 * zoom() ? closedRight : right;
    const distance = Math.max(0, target - origin);
    const to = button ? distance : 0;
    motion = startSlide(main, { origin, from, to, panel, distance });
    watchSize();
    if (button) {
      motion.button = button;
      if (panel.contains(button) && button.matches(panelClose))
        motion.owner = button.closest(panelShell + ", #Desktop_PanelContainer_Id");
      if (native && panel.contains(native)) {
        motion.closing = nativePanelState(panel, readPanel);
        watchHandoff(panel);
      }
    }
    motion.effects[0].onfinish = finish;
  }

  function remember(event: Event) {
    if (event.defaultPrevented || (motion?.releasing && !event.isTrusted)) return;
    const keyboard = event instanceof KeyboardEvent;
    if (keyboard && (event.key !== "Escape" || event.repeat)) return;
    if (pending && (keyboard || event.type === "pointerdown")) discardSnapshot();
    const path = event.composedPath();
    if (keyboard && path.some(node => node instanceof Element &&
        node.matches("dialog[open], [aria-modal=true], [role=dialog], [role=menu]"))) return;
    const button = keyboard ? undefined : path.find((node): node is HTMLButtonElement =>
      node instanceof HTMLButtonElement && node.matches(controls));
    if ((!keyboard && (!button || !isNativeButtonAvailable(button))) || main.closest(nativeCinema)) return;
    if (motion?.releasing) {
      if (event.type === "click" && button?.matches(nativeControls) &&
          motion.panel && rightPanel(main) === motion.panel) slideLive(motion.panel);
      return;
    }
    if (event.type === "pointerdown" && button?.matches(activeControls)) return;
    const nativeButton = button?.matches(nativeControls);
    if (nativeButton && event.type === "click" && !native?.hasAttribute("data-spotify-plus-peek-hidden"))
      scheduleLayout();
    const panel = rightPanel(main);
    if (!panel) return;
    // Header closes belong to their own panel, including inside shadow DOM.
    // Only the matching docked sidebar can claim an external Lyssna toggle.
    if (button && !nativeButton && !path.includes(panel) &&
        !(button.matches(reviewToggle) && panel.matches(reviewPanel))) return;
    // One deferred close can be reversed from either the header or the
    // playbar. Sending that second click to Spotify would close it again.
    if (button && event.type === "click" && event.isTrusted && motion?.button &&
        motion.panel === panel && motion.button !== button &&
        button.matches(nowPlayingAction) && (motion.button.matches(nowPlayingAction) ||
          (motion.owner && panel.contains(motion.owner))) && isNowPlayingOpen()) {
      cancelImmediateEvent(event);
      slideLive(panel);
      return;
    }
    if (nativeButton) {
      // The review controller needs the original trusted click to hand off to Spotify.
      if (panel.classList.contains("lyssna-review-sidebar")) return;
      if (motion?.button && motion.button !== button) {
        if (event.type === "click") slideLive(panel);
        return;
      }
    }
    if (button && closesPanel(button, panel)) {
      if (event.type === "pointerdown") return;
      // With an unknown collapsed width, let the host reveal that width first.
      if (event.isTrusted && (closedRight !== undefined ||
          (native?.hasAttribute("data-spotify-plus-peek-hidden") && panel.contains(native)))) {
        cancelImmediateEvent(event);
        slideLive(panel, motion?.button === button ? undefined : button);
        return;
      }
    } else if (nativeButton && button?.matches("[aria-pressed=false], [data-active=false]") &&
        button.dataset.testid !== "cover-art-button") {
      // An explicitly inactive toggle selects another panel. Leave the
      // trusted event alone and avoid copying the outgoing panel.
      return;
    }
    const content = snapshotContent(panel);
    // A proxy can forward its click to Spotify's header in the same turn.
    if (pending && pending.panel === panel && pending.content === content &&
        (pending.button === button || (!event.isTrusted && pending.button?.matches(nowPlayingAction) &&
          button?.matches(nowPlayingAction)))) return;
    discardSnapshot();
    const moving = motion?.panel === panel ? motion : undefined;
    moving?.syncWidth();
    const right = main.getBoundingClientRect().right;
    const origin = moving?.origin ?? right;
    pending = { layer: capturePanel(panel, right - origin), panel, content, origin, button };
    expiry = window.setTimeout(discardSnapshot, 1800);
    scheduleLayout();
  }

  function checkLayout(revealing = false) {
    window.cancelAnimationFrame(checkFrame);
    checkFrame = 0;
    if (viewport !== window.innerWidth) {
      viewport = window.innerWidth;
      closedRight = undefined;
      discardSnapshot();
      if (!motion?.releasing) {
        if (motion?.button && main.isConnected) finish();
        else settle();
        return;
      }
      // A simultaneous panel removal or replacement may be the last
      // resize we receive while waiting for Spotify to finish closing.
    }
    const visible = motion || pending ? rightPanel(main, !!motion?.panel && !motion.releasing) : null;
    // The host can restore a different panel before our close is sent or
    // in a replacement slot. Give it the remaining travel from this frame.
    if (motion?.closing && visible && changedPanel(visible))
      return slideLive(visible, undefined, motion.releasing ? undefined : movingRight(motion));
    if (motion?.releasing) {
      const panel = motion.panel;
      // A fresh slot can reopen the same panel after the close was sent.
      // It has no running effect to keep its edge aligned with the main view.
      if (visible && visible !== panel && visible.offsetWidth >= minPanelWidth) return slideLive(visible);
      // Peek can hide its content before the outer slot gives up its
      // column. Keep the final frame until ResizeObserver sees it shrink.
      if (panel?.isConnected && (!visible || visible === panel) && panel.offsetWidth >= minPanelWidth) return;
      settle();
      if (!visible && previous.width) closedRight = previous.right;
      return;
    }
    let from = previous.right;
    const interrupted = motion;
    if (pending && visible && (pending.panel !== visible || pending.content !== snapshotContent(visible)))
      discardSnapshot();
    if (interrupted) {
      if ((visible ?? undefined) === interrupted.panel) return;
      from = movingRight(interrupted);
      stop();
      watchSize();
    }
    let bounds = main.getBoundingClientRect();
    // Library can move our left edge without changing the closed right
    // edge. A running slide already compensates for that movement.
    const resized = previous.left !== bounds.left && from !== bounds.right && !(interrupted && placement);
    previous = bounds;
    if (resized || !bounds.width || main.closest(nativeCinema)) {
      closedRight = undefined;
      discardSnapshot();
      return;
    }
    let space = from - bounds.right;
    // Peek can report "open" before the panel has a width. Start from
    // the closed edge now so the late width participates in the same slide.
    const mounting = revealing && !interrupted && space >= 0;
    const scale = zoom();
    if (!mounting && Math.abs(space) < (interrupted ? 1 : minPanelWidth) * scale) return;
    // A narrower replacement can move the main edge to the right while
    // the sidebar is still open. Keep the new panel on the same timeline
    // as the main slot, including when it starts left of its resting edge.
    const opening = mounting || space > 0 || !!(interrupted && visible);
    // Resizing a wide sidebar can give the main view as much space as
    // closing one. Don't animate or learn a closed edge while it's open.
    if (!opening && !interrupted) {
      const remaining = pending ? visible : rightPanel(main);
      if (remaining && remaining.offsetWidth >= minPanelWidth) {
        discardSnapshot();
        return;
      }
    }
    const panel = opening ? visible ?? rightPanel(main, mounting) ?? undefined : undefined;
    if (opening && (!panel || (!interrupted && Math.abs(panel.getBoundingClientRect().width - space) > 64 * scale))) return;
    // A snapshot close leaves the collapsed Peek strip in the grid. Its
    // negative margin can still be transitioning when we learn the closed
    // edge. Measure the final margin on both opening and closing.
    const peek = panel ?? (!visible ? native : null);
    if (peek && holdPeek(peek)) {
      previous = bounds = main.getBoundingClientRect();
      space = from - bounds.right;
    }
    // When Spotify replaces a live panel, its old origin is the open edge.
    // Retain the measured closed edge and time the remaining travel against
    // the full width of the new panel, even if the two widths are equal.
    if (!interrupted) closedRight = opening ? from : bounds.right;
    else if (!visible) closedRight = bounds.right;
    const opposite = interrupted && visible ? closedRight ?? visible.getBoundingClientRect().right : interrupted?.origin;
    // The live slide may have advanced between capture and removal.
    const snapshot = !opening && !visible && pending
      ? { layer: pending.layer, offset: from - pending.origin } : undefined;
    discardSnapshot();
    if (snapshot) document.body.append(snapshot.layer);
    motion = startSlide(main, {
      origin: bounds.right, from: space, panel, snapshot,
      distance: opposite === undefined ? undefined : opposite - bounds.right,
    });
    watchSize();
    motion.effects[0].onfinish = settle;
  }

  function scheduleLayout() {
    if (!checkFrame) checkFrame = window.requestAnimationFrame(measure);
  }

  // Spotify can replace the outer grid item while keeping the panel and
  // its controls. Move the running effect before the replacement is painted.
  function reattachPanel() {
    if (!motion?.panel || motion.panel.isConnected) return;
    // A new resize rail or Peek wrapper can replace the first child even
    // when the aside that owns the pending close survived the move.
    const anchor = motion.owner?.isConnected ? motion.owner : motion.content;
    if (!anchor?.isConnected) return;
    const panel = rightPanel(main, !motion.releasing);
    const effect = motion.effects.at(-1)?.effect;
    if (!panel?.contains(anchor) || !(effect instanceof KeyframeEffect) || effect.target !== motion.panel) return;
    effect.target = panel;
    motion.panel = panel;
    motion.content = panel.firstElementChild;
    watchHandoff(panel);
    return true;
  }

  function onChange(records: MutationRecord[]) {
    const replaced = records.some(record => record.type === "childList");
    if (replaced) {
      const previousNavigation = navigation;
      watchPanel();
      const moved = reattachPanel();
      if (motion?.panel && !grid?.hasAttribute(slideAttribute)) holdPeek(motion.panel);
      if (motion && (moved || navigation !== previousNavigation)) {
        // Either column can shift the main slot immediately, then continue
        // resizing on its own timeline.
        motion.syncWidth();
        watchSize();
      }
    }
    // Native Peek can change the collapse class and aria-hidden in different
    // turns. Start once, when the last condition hiding the panel clears.
    const nextHidden = !!native && peekHidden(native);
    if (hidden !== nextHidden) {
      hidden = nextHidden;
      checkLayout(!!native && !hidden);
    } else if (replaced) scheduleLayout();
  }

  function watchPanel() {
    if (!grid) return;
    changes.disconnect();
    changes.observe(grid, { childList: true });
    navigation = grid.querySelector(":scope > .Root__nav-bar");
    native = preferredPanel(grid, ".Root__right-sidebar");
    if (!native) return;
    changes.observe(native, { childList: true, attributeFilter: ["class", "data-spotify-plus-peek-hidden"] });
    // Watch the Peek shell through wrapper replacements, never the list or
    // lyrics subtree inside its content.
    const content = native.querySelector(".Root__right-sidebar-peekContent");
    const peek = content ?? native.querySelector(".Root__right-sidebar-peek");
    for (let node = peek; node && node !== native; node = node.parentElement)
      changes.observe(node, { childList: node !== content, attributeFilter: ["class", "aria-hidden"] });
    for (let wrapper = native?.parentElement; wrapper && wrapper !== grid; wrapper = wrapper.parentElement)
      changes.observe(wrapper, { childList: true });
  }

  watchPanel();
  hidden = !!native && peekHidden(native);
  resize.observe(main);
  const detach = [
    listen(window, "resize", () => {
      discardSnapshot();
      measure();
    }),
    listen(window, "pointerdown", remember, true),
    listen(window, "click", remember, true),
    listen(window, "keydown", remember, true),
  ];
  return {
    // A reparented main view is still connected, but the old grid no
    // longer receives Peek changes or supplies the right zoom and slot.
    attached: () => main.isConnected && (placement
      ? placement.mainSlot.parentElement === grid && placement.mainSlot.contains(main)
      : main.parentElement === parent),
    dispose() {
      changes.disconnect();
      for (const remove of detach) remove();
      discardSnapshot();
      if (main.isConnected) sendClose();
      stop();
    },
  };
}

// Only listen to Spotify input while slides can run. Host sync also covers
// an initially missing main view and replacements during navigation.
export function sidebarMotion(mainView: Host["mainView"], readPanel: Host["rightSidebarPanel"]) {
  let reduced: MediaQueryList | undefined;
  let controller: ReturnType<typeof animateRightSidebar> | undefined;

  function sync() {
    if (!reduced || reduced.matches || controller?.attached()) return;
    controller?.dispose();
    const main = mainView();
    controller = main ? animateRightSidebar(main, readPanel) : undefined;
  }

  function reset() {
    controller?.dispose();
    controller = undefined;
    sync();
  }

  function setEnabled(enabled: boolean) {
    if (!!reduced === enabled) return;
    reduced?.removeEventListener("change", reset);
    reduced = enabled ? motionPreference() : undefined;
    reduced?.addEventListener("change", reset);
    reset();
  }

  return { sync, setEnabled };
}
