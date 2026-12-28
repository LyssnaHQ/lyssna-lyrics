import { lyssnaLogo, type Host } from "./host";
import { WrappedView } from "./lazy-panels";
import { motionPreference } from "./motion-preference";
import { playbarSelectors } from "./playbar-controls";
import { readSettingFlag } from "./settings";
import { SongSheetScope } from "./song-sheet";
import type { RenderCaptions } from "./wrapped-view";
import lyricsStyles from "./lyssna/lyrics.css?inline";
import feedbackCss from "./feedback-notice.css?inline";
import styles from "./wrapped-launcher.css?inline";

const availabilityIntervalMs = 6 * 60 * 60 * 1000;

export function startWrapped(host: Host, renderCaptions: RenderCaptions, onOpen: () => void) {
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
  const resumeControls = document.createElement("div");
  resumeControls.className = "lyssna-wrapped-resume";
  resumeControls.setAttribute("role", "group");
  resumeControls.setAttribute("aria-label", "Suspended Wrapped");
  const resumeButton = document.createElement("button");
  resumeButton.type = "button";
  resumeButton.className = "lyssna-wrapped-resume-open";
  resumeButton.innerHTML = `${lyssnaLogo}<span>Resume Wrapped</span>`;
  const dismissButton = document.createElement("button");
  dismissButton.type = "button";
  dismissButton.className = "lyssna-wrapped-resume-close";
  dismissButton.setAttribute("aria-label", "Close Wrapped");
  dismissButton.title = "Close Wrapped";
  dismissButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"/></svg>';
  resumeControls.append(resumeButton, dismissButton);
  const logo = trigger.querySelector("svg");
  const triggerLabel = trigger.querySelector("span");
  const reducedMotion = motionPreference();
  let logoSpin: Animation | undefined;
  let view: { element: HTMLElement; root: ReturnType<Host["mount"]>; account?: string;
    nowPlayingOpen: boolean; started: boolean; suspended: boolean; render(): void } | undefined;
  let nowPlayingPanel: HTMLElement | null = null;
  let resumePlaybar: Element | null = null;
  const resumeSize = new ResizeObserver(placeResume);
  const nowPlayingSize = new ResizeObserver(syncNowPlayingVisibility);
  let unavailable: { account?: string; timer: number } | undefined;

  function syncTrigger() {
    const search = document.querySelector(".main-globalNav-searchContainer > .main-globalNav-searchInputSection");
    if (!search || (unavailable && !view)) slot.remove();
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

  function syncNowPlayingVisibility() {
    if (!view) return;
    const nowPlayingOpen = isNowPlayingOpen();
    if (nowPlayingOpen === view.nowPlayingOpen) return;
    view.nowPlayingOpen = nowPlayingOpen;
    view.render();
  }

  function placeResume() {
    const bounds = resumePlaybar?.getBoundingClientRect();
    if (bounds && bounds.height > 0) {
      resumeControls.style.setProperty("--wrapped-playbar-offset", `${Math.max(0, window.innerHeight - bounds.top)}px`);
    } else {
      resumeControls.style.removeProperty("--wrapped-playbar-offset");
    }
  }

  function syncResumePosition() {
    const bar = document.querySelector(playbarSelectors.bar);
    if (resumePlaybar !== bar) {
      resumeSize.disconnect();
      resumePlaybar = bar;
      if (bar) resumeSize.observe(bar);
    }
    placeResume();
  }

  function hideResume() {
    resumeSize.disconnect();
    resumePlaybar = null;
    window.removeEventListener("resize", placeResume);
    resumeControls.remove();
  }

  function close(refocus = true) {
    if (!view) return;
    const current = view;
    view = undefined;
    nowPlayingSize.disconnect();
    current.root.unmount();
    current.element.remove();
    hideResume();
    trigger.setAttribute("aria-expanded", "false");
    if (unavailable) slot.remove();
    else if (refocus) trigger.focus();
  }

  function suspend() {
    if (!view || view.suspended) return;
    if (!view.started) { close(false); return; }
    view.suspended = true;
    view.element.classList.add("lyssna-wrapped-suspended");
    view.element.inert = true;
    trigger.setAttribute("aria-expanded", "false");
    document.body.append(resumeControls);
    syncResumePosition();
    window.addEventListener("resize", placeResume);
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
    hideResume();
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
    const session = {
      element, root, account, nowPlayingOpen: isNowPlayingOpen(), started: false, suspended: false,
      render(): void {
        root.render(<SongSheetScope container={element.ownerDocument.body}>
          <WrappedView host={host} account={account} renderCaptions={renderCaptions} nowPlayingOpen={session.nowPlayingOpen}
            suspended={session.suspended} onStart={() => { session.started = true; }} onAvailability={onAvailability} suspend={suspend} close={close} />
        </SongSheetScope>);
      },
    };
    view = session;
    if (nowPlayingPanel) nowPlayingSize.observe(nowPlayingPanel);
    trigger.setAttribute("aria-expanded", "true");
    session.render();
  }

  trigger.setAttribute("aria-expanded", "false");
  trigger.addEventListener("click", toggle);
  trigger.addEventListener("transitionstart", spinWithLabel);
  resumeButton.addEventListener("click", resume);
  const dismissResume = () => close();
  dismissButton.addEventListener("click", dismissResume);

  return {
    suspend,
    setNowPlayingPanel(panel: HTMLElement | null) {
      if (panel !== nowPlayingPanel) {
        nowPlayingSize.disconnect();
        nowPlayingPanel = panel;
        if (view && panel) nowPlayingSize.observe(panel);
      }
      syncNowPlayingVisibility();
    },
    sync() {
      const main = host.mainView();
      const account = host.spotifyUsername();
      if (view && view.account !== account) close(false);
      if (unavailable && unavailable.account !== account) clearAvailability();
      syncTrigger();
      if (view?.suspended) syncResumePosition();
      else if (view && main) attachView(main, view.element);
    },
    dispose() {
      clearAvailability();
      close(false);
      trigger.removeEventListener("click", toggle);
      trigger.removeEventListener("transitionstart", spinWithLabel);
      resumeButton.removeEventListener("click", resume);
      dismissButton.removeEventListener("click", dismissResume);
      logoSpin?.cancel();
      slot.remove();
    },
  };
}
