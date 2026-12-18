import { useLayoutEffect, useRef, useState } from "react";
import { nativePlayPauseButton } from "../playbar-controls";
import creatorCss from "./ttml-creator.css?inline";
import meterCss from "./recording-meter.css?inline";
import dropdownCss from "../dropdown.css?inline";

export type CreatorPlaybarSlots = {
  wave?: HTMLElement;
  play?: HTMLElement;
  spectrogram?: HTMLElement;
  transport?: HTMLElement;
};

export const creatorPlaybarSelector = '[data-testid="now-playing-bar"], .Root__now-playing-bar';
const previousSelector = '[data-testid="control-button-skip-back"]';
const nextSelector = '[data-testid="control-button-skip-forward"]';
type SongEdge = "start" | "end";

export function creatorSongEdge(view: Window & typeof globalThis, target: EventTarget | undefined): SongEdge | undefined {
  if (!(target instanceof view.Element)) return;
  const button = target.closest(`button:is(${previousSelector}, ${nextSelector})`);
  if (button?.closest(creatorPlaybarSelector)) return button.matches(previousSelector) ? "start" : "end";
}

export function useCreatorPlaybar(view: Window & typeof globalThis, open: boolean, reduceMotion: boolean,
  seekEdge: (edge: SongEdge) => boolean) {
  const [slots, setSlots] = useState<CreatorPlaybarSlots>();
  const seek = useRef(seekEdge);
  useLayoutEffect(() => { seek.current = seekEdge; }, [seekEdge]);
  useLayoutEffect(() => {
    if (!open) { setSlots(undefined); return; }
    const { document } = view;
    const dock = document.createElement("div");
    dock.className = "lyssna-editor-dock";
    const shadow = dock.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `${creatorCss}\n${meterCss}\n${dropdownCss}`;
    const wave = document.createElement("div");
    wave.className = "lyssna-editor-wave-slot";
    shadow.append(style, wave);

    const play = document.createElement("div");
    play.className = "lyssna-editor-play-slot";
    let previous: CreatorPlaybarSlots | undefined;
    let transportPosition: { bar: HTMLElement; center: HTMLElement; controls: HTMLElement; before: Element | null; after: Element | null } | undefined;
    function alignTransport() {
      if (!transportPosition) return;
      const { bar, center, controls } = transportPosition;
      const barBounds = bar.getBoundingClientRect();
      const centerBounds = center.getBoundingClientRect();
      const timeline = wave.getBoundingClientRect();
      const height = controls.getBoundingClientRect().height;
      // Keep the floating controls clear of the waveform even on short playbars.
      const top = timeline.height ? Math.min(barBounds.top, timeline.top - height / 2 - 6) : barBounds.top;
      const divider = top - centerBounds.top - center.clientTop;
      const midpoint = barBounds.left + barBounds.width / 2 - centerBounds.left - center.clientLeft;
      center.style.setProperty("--lyssna-editor-divider", `${divider}px`);
      center.style.setProperty("--lyssna-editor-center", `${midpoint}px`);
    }
    const transportObserver = new view.ResizeObserver(alignTransport);

    function observeTransport(bar?: HTMLElement, center?: HTMLElement, controls?: HTMLElement | null) {
      const before = center?.previousElementSibling ?? null;
      const after = center?.nextElementSibling ?? null;
      if (transportPosition?.bar === bar && transportPosition?.center === center && transportPosition?.controls === controls &&
        transportPosition?.before === before && transportPosition?.after === after) return;
      transportObserver.disconnect();
      transportPosition?.center.style.removeProperty("--lyssna-editor-divider");
      transportPosition?.center.style.removeProperty("--lyssna-editor-center");
      transportPosition = bar && center && controls ? { bar, center, controls, before, after } : undefined;
      if (!transportPosition) return;
      transportObserver.observe(transportPosition.bar);
      transportObserver.observe(transportPosition.center);
      transportObserver.observe(transportPosition.controls);
      transportObserver.observe(wave);
      if (before) transportObserver.observe(before);
      if (after) transportObserver.observe(after);
      alignTransport();
    }

    function sync() {
      const bar = document.querySelector<HTMLElement>(creatorPlaybarSelector);
      const controls = bar?.querySelector<HTMLElement>('[data-testid="player-controls"], .player-controls');
      const center = controls?.closest<HTMLElement>(".main-nowPlayingBar-center, [data-npb-secondary]") ?? controls?.parentElement;
      const fullscreen = document.fullscreenElement;
      if (!bar || !center || (fullscreen && !fullscreen.contains(bar))) {
        observeTransport();
        dock.remove();
        play.remove();
        if (previous) setSlots(previous = undefined);
        return;
      }
      if (dock.parentElement !== center) center.append(dock);
      observeTransport(bar, center, controls);
      const nativePlay = controls?.querySelector(nativePlayPauseButton);
      if (nativePlay && nativePlay.previousElementSibling !== play) nativePlay.before(play);
      if (!nativePlay) play.remove();
      const next = {
        wave,
        play: nativePlay ? play : undefined,
        spectrogram: bar.querySelector<HTMLElement>(".lyssna-editor-spectrogram-slot") ?? undefined,
        transport: controls ?? undefined,
      };
      if (!previous || previous.play !== next.play ||
        previous.spectrogram !== next.spectrogram || previous.transport !== next.transport) {
        setSlots(previous = next);
      }
    }

    function onSkip(event: MouseEvent) {
      const edge = creatorSongEdge(view, event.composedPath()[0]);
      if (!edge || !seek.current(edge)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    sync();
    const observer = new view.MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("click", onSkip, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("click", onSkip, true);
      observeTransport();
      dock.remove();
      play.remove();
    };
  }, [view, open]);
  useLayoutEffect(() => {
    slots?.wave?.classList.toggle("reduce-motion", reduceMotion);
  }, [slots, reduceMotion]);
  return slots;
}
