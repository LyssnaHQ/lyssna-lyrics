import type { Host } from "../../host";
import { getSettings, hasStandalonePerformanceAdviser, subscribeSettings } from "../config";
import { startRuntimeCssPatches } from "./performanceCssPatches";
import styles from "./performance-adviser.css?inline";

const homeSelector = '[data-testid="home-page"]';
const scrollingClass = "lyssna-perf-home-scrolling";

function hidePlayButtonsWhileScrolling() {
  const signals = ["scroll", "wheel", "touchmove"];
  let home: Element | null = null;
  let scrolling: Element | undefined;
  let timer: number | undefined;
  let resumeAt = 0;

  const clear = () => {
    scrolling?.classList.remove(scrollingClass);
    scrolling = undefined;
  };
  const onScroll = (event: Event) => {
    if (performance.now() < resumeAt) return;
    if (!home?.isConnected) home = document.querySelector(homeSelector);
    if (!home) return;
    const target = event.target;
    if (target !== document && !(target instanceof Element && (home.contains(target) || target.contains(home)))) return;
    if (scrolling !== home) {
      clear();
      home.classList.add(scrollingClass);
      scrolling = home;
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      clear();
      // Restoring the button can itself trigger scrolling in some themes.
      resumeAt = performance.now() + 300;
    }, 180);
  };
  for (const signal of signals) document.addEventListener(signal, onScroll, { capture: true, passive: true });
  return () => {
    for (const signal of signals) document.removeEventListener(signal, onScroll, true);
    window.clearTimeout(timer);
    clear();
  };
}

function pauseOffscreenAnimations(host: Host) {
  type Target = { animations: CSSAnimation[]; offscreen: boolean };
  const targets = new Map<Element, Target>();
  const paused = new Set<CSSAnimation>();
  let timer: number | undefined;

  const resume = (animation: CSSAnimation) => {
    if (paused.delete(animation) && animation.playState === "paused") animation.play();
  };
  const apply = (target: Target) => {
    for (const animation of target.animations) {
      if (!target.offscreen) resume(animation);
      else if (animation.playState === "running" && !paused.has(animation)) {
        animation.pause();
        paused.add(animation);
      }
    }
  };
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const target = targets.get(entry.target);
      if (!target) continue;
      target.offscreen = !entry.isIntersecting;
      apply(target);
    }
  }, { rootMargin: "80px" });
  const collect = () => {
    const current = new Map<Element, CSSAnimation[]>();
    for (const animation of document.getAnimations()) {
      const effect = animation.effect;
      if (!(animation instanceof CSSAnimation) || !(effect instanceof KeyframeEffect) ||
        !effect.target?.isConnected || effect.getTiming().iterations !== Infinity) continue;
      const animations = current.get(effect.target);
      if (animations) animations.push(animation);
      else if (current.size < 500) current.set(effect.target, [animation]);
    }
    for (const [element, target] of targets) {
      const animations = current.get(element);
      for (const animation of target.animations) if (!animations?.includes(animation)) resume(animation);
      if (!animations) {
        observer.unobserve(element);
        targets.delete(element);
      }
    }
    for (const [element, animations] of current) {
      const target = targets.get(element);
      if (target) {
        target.animations = animations;
        apply(target);
      } else {
        targets.set(element, { animations, offscreen: false });
        observer.observe(element);
      }
    }
  };
  const schedule = () => {
    if (timer !== undefined) return;
    timer = window.setTimeout(() => { timer = undefined; collect(); }, 250);
  };
  const stopRoute = host.watchViewSwitch(schedule);
  document.addEventListener("animationstart", schedule, true);
  collect();
  const late = window.setTimeout(collect, 1500);
  return () => {
    stopRoute();
    document.removeEventListener("animationstart", schedule, true);
    observer.disconnect();
    window.clearTimeout(timer);
    window.clearTimeout(late);
    for (const animation of paused) resume(animation);
    targets.clear();
  };
}

export function startPerformanceAdviser(host: Host) {
  const root = document.documentElement;
  let style: HTMLStyleElement | undefined;
  let stopCards: (() => void) | undefined;
  let stopOffscreen: (() => void) | undefined;
  let stopCssPatches: (() => void) | undefined;
  const sync = () => {
    const settings = getSettings();
    // Lyssna owns this tweak even when Performance Adviser manages its own patches.
    const idleLayers = settings.enhanceSpotifyPerformance && settings.performanceIdleLayers;
    const enabled = settings.enhanceSpotifyPerformance && !hasStandalonePerformanceAdviser();
    const header = enabled && settings.performanceHeaderBlur;
    const cards = enabled && settings.performanceHomePlayButton;
    const covers = enabled && settings.performancePauseCoverArt;
    const offscreen = enabled && settings.performancePauseOffscreen;
    const cssPatches = enabled && settings.performanceCssPatches;
    const needsStyle = idleLayers || header || cards || covers;
    if (needsStyle && !style) {
      style = document.createElement("style");
      style.textContent = styles;
      document.head.append(style);
    } else if (!needsStyle) {
      style?.remove();
      style = undefined;
    }
    root.classList.toggle("lyssna-perf-idle-layers", idleLayers);
    root.classList.toggle("lyssna-perf-opaque-headers", header);
    root.classList.toggle("lyssna-perf-pause-covers", covers);
    if (cards) stopCards ??= hidePlayButtonsWhileScrolling();
    else { stopCards?.(); stopCards = undefined; }
    if (offscreen && typeof IntersectionObserver === "function" && typeof CSSAnimation === "function")
      stopOffscreen ??= pauseOffscreenAnimations(host);
    else { stopOffscreen?.(); stopOffscreen = undefined; }
    if (cssPatches) stopCssPatches ??= startRuntimeCssPatches(host);
    else { stopCssPatches?.(); stopCssPatches = undefined; }
  };
  let unsubscribe: (() => void) | undefined;
  // Channel switches start the next bundle before disposing the current one.
  const startup = window.setTimeout(() => {
    unsubscribe = subscribeSettings(sync);
    sync();
  }, 0);
  // Marketplace extensions can finish loading after Lyssna starts.
  const late = window.setTimeout(sync, 4000);
  return () => {
    window.clearTimeout(startup);
    window.clearTimeout(late);
    unsubscribe?.();
    stopCssPatches?.();
    stopOffscreen?.();
    stopCards?.();
    style?.remove();
    root.classList.remove("lyssna-perf-idle-layers", "lyssna-perf-opaque-headers", "lyssna-perf-pause-covers");
  };
}
