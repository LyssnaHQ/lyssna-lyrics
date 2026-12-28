import { lyssnaLogo, type Host } from "./host";
import { WrappedView } from "./lazy-panels";
import { motionPreference } from "./motion-preference";
import type { createWrappedResume } from "./wrapped-resume";
import { readSettingFlag } from "./settings";
import { SongSheetScope } from "./song-sheet";
import lyricsStyles from "./lyssna/lyrics.css?inline";
import feedbackCss from "./feedback-notice.css?inline";
import styles from "./wrapped-launcher.css?inline";

const availabilityIntervalMs = 6 * 60 * 60 * 1000;

type Session = {
  element: HTMLElement;
  root: ReturnType<Host["mount"]>;
  account?: string;
  nowPlayingOpen: boolean;
  controls?: ReturnType<typeof createWrappedResume>;
  suspended: boolean;
  render(): void;
};

export function startWrapped(host: Host, onOpen: () => void) {
  // Remove recaps saved by earlier Canary builds.
  try { indexedDB.deleteDatabase("lyssna-wrapped"); }
  catch { /* Access to browser storage may be disabled. */ }

  const slot = document.createElement("div");
  slot.className = "lyssna-wrapped-slot";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "lyssna-wrapped-trigger";
  trigger.innerHTML = `${lyssnaLogo}<span>Wrapped</span>`;
  trigger.setAttribute("aria-label", "Spotify Wrapped");
  slot.append(trigger);
  const logo = trigger.querySelector("svg");
  const triggerLabel = trigger.querySelector("span");
  const reducedMotion = motionPreference();
  let logoSpin: Animation | undefined;
  let view: Session | undefined;
  let nowPlayingPanel: HTMLElement | null = null;
  let nowPlayingSize: ResizeObserver | undefined;
  let unavailable: { account?: string; timer: number } | undefined;

  function syncTrigger() {
    const search = (!unavailable || view) &&
      document.querySelector(".main-globalNav-searchContainer > .main-globalNav-searchInputSection");
    if (!search) slot.remove();
    else if (search.nextElementSibling !== slot) search.after(slot);
  }

  // Get Started already checks eligibility through Lyssna. Only a confirmed
  // absence hides the button, and expiry restores it without polling Spotify.
  function onAvailability(available: boolean) {
    clearAvailability();
    if (!available) unavailable = { account: view?.account, timer: window.setTimeout(() => {
      unavailable = undefined;
      syncTrigger();
    }, availabilityIntervalMs) };
  }

  function clearAvailability() {
    window.clearTimeout(unavailable?.timer);
    unavailable = undefined;
  }

  function spinLogo() {
    if (logoSpin?.playState === "running" || reducedMotion.matches || readSettingFlag("reduce_motion")) return;
    logoSpin = logo?.animate({ transform: ["rotate(0turn)", "rotate(1turn)"] }, {
      duration: 620,
      easing: "cubic-bezier(.45, 0, .3, 1)",
    });
  }

  function spinWithLabel(event: TransitionEvent) {
    if (event.target === triggerLabel && event.propertyName === "opacity" &&
      trigger.matches(":hover, :focus-visible")) spinLogo();
  }

  function isNowPlayingOpen() {
    return !!nowPlayingPanel?.checkVisibility({ visibilityProperty: true }) &&
      !nowPlayingPanel.closest('[aria-hidden="true"], [inert], .Root__right-sidebar-collapsed');
  }

  function observeNowPlaying() {
    nowPlayingSize?.disconnect();
    if (view && nowPlayingPanel) {
      nowPlayingSize ??= new ResizeObserver(syncNowPlayingVisibility);
      nowPlayingSize.observe(nowPlayingPanel);
    }
  }

  function syncNowPlayingVisibility() {
    if (!view) return;
    const nowPlayingOpen = isNowPlayingOpen();
    if (nowPlayingOpen === view.nowPlayingOpen) return;
    view.nowPlayingOpen = nowPlayingOpen;
    view.render();
  }

  function close(refocus = true) {
    if (!view) return;
    const current = view;
    view = undefined;
    nowPlayingSize?.disconnect();
    current.root.unmount();
    current.element.remove();
    current.controls?.dispose();
    trigger.setAttribute("aria-expanded", "false");
    if (unavailable) slot.remove();
    else if (refocus) trigger.focus();
  }

  function suspend() {
    if (!view || view.suspended) return;
    if (!view.controls) { close(false); return; }
    view.suspended = true;
    view.element.classList.add("lyssna-wrapped-suspended");
    view.element.inert = true;
    trigger.setAttribute("aria-expanded", "false");
    view.controls.show();
    view.render();
  }

  function attachView(main: HTMLElement, element: HTMLElement) {
    if (element.parentElement === main) return;
    if (element.isConnected && typeof main.moveBefore === "function") main.moveBefore(element, null);
    else main.append(element);
  }

  function resume() {
    const current = view;
    const main = host.mainView();
    if (!current?.suspended || !main) return;
    if (host.spotifyUsername() !== current.account) { close(false); return; }
    onOpen();
    attachView(main, current.element);
    current.nowPlayingOpen = isNowPlayingOpen();
    current.suspended = false;
    current.element.classList.remove("lyssna-wrapped-suspended");
    current.element.inert = false;
    trigger.setAttribute("aria-expanded", "true");
    current.controls?.hide();
    current.render();
  }

  function toggle() {
    if (view) {
      if (view.suspended) resume();
      else suspend();
      return;
    }
    const main = host.mainView();
    if (!main) return;
    onOpen();
    const element = document.createElement("div");
    element.className = "lyssna-wrapped-host";
    const shadow = element.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `${lyricsStyles}\n${feedbackCss}${styles}`;
    const mount = document.createElement("div");
    mount.className = "wrapped-mount";
    shadow.append(style, mount);
    main.append(element);
    const root = host.mount(mount);
    const account = host.spotifyUsername();
    // Get Started supplies the resume controls from the lazy Wrapped module.
    const session: Session = {
      element, root, account, nowPlayingOpen: isNowPlayingOpen(), suspended: false,
      render(): void {
        root.render(<SongSheetScope container={element.ownerDocument.body}>
          <WrappedView host={host} account={account} nowPlayingOpen={session.nowPlayingOpen}
            suspended={session.suspended} onStart={create => { session.controls ??= create(resume, () => close()); }}
            onAvailability={onAvailability} suspend={suspend} close={close} />
        </SongSheetScope>);
      },
    };
    view = session;
    observeNowPlaying();
    trigger.setAttribute("aria-expanded", "true");
    session.render();
  }

  trigger.setAttribute("aria-expanded", "false");
  trigger.addEventListener("click", toggle);
  trigger.addEventListener("transitionstart", spinWithLabel);

  return {
    suspend,
    setNowPlayingPanel(panel: HTMLElement | null) {
      if (panel !== nowPlayingPanel) {
        nowPlayingPanel = panel;
        observeNowPlaying();
      }
      syncNowPlayingVisibility();
    },
    sync() {
      if (view || unavailable) {
        const account = host.spotifyUsername();
        if (view && view.account !== account) close(false);
        if (unavailable && unavailable.account !== account) clearAvailability();
      }
      syncTrigger();
      if (!view) return;
      if (view.suspended) view.controls?.sync();
      else {
        const main = host.mainView();
        if (main) attachView(main, view.element);
      }
    },
    dispose() {
      clearAvailability();
      close(false);
      trigger.removeEventListener("click", toggle);
      trigger.removeEventListener("transitionstart", spinWithLabel);
      logoSpin?.cancel();
      slot.remove();
    },
  };
}
