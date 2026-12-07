import { useLayoutEffect, useRef, useState } from "react";
import creatorCss from "./ttml-creator.css?inline";
import meterCss from "./recording-meter.css?inline";

export type CreatorPlaybarSlots = {
  wave?: HTMLElement;
  speed?: HTMLElement;
  play?: HTMLElement;
  spectrogram?: HTMLElement;
  transport?: HTMLElement;
};

const playbarSelector = '[data-testid="now-playing-bar"], .Root__now-playing-bar';
const playSelector = '[data-testid="control-button-playpause"]';
const previousSelector = '[data-testid="control-button-skip-back"]';
const nextSelector = '[data-testid="control-button-skip-forward"]';
type SongEdge = "start" | "end";

export function creatorSongEdge(view: Window & typeof globalThis, target: EventTarget | undefined): SongEdge | undefined {
  if (!(target instanceof view.Element)) return;
  const button = target.closest(`button:is(${previousSelector}, ${nextSelector})`);
  if (button?.closest(playbarSelector)) return button.matches(previousSelector) ? "start" : "end";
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
    style.textContent = `${creatorCss}\n${meterCss}`;
    const wave = document.createElement("div");
    wave.className = "lyssna-editor-wave-slot";
    shadow.append(style, wave);

    const speed = document.createElement("div");
    speed.className = "lyssna-editor-speed-slot";
    const play = document.createElement("div");
    play.className = "lyssna-editor-play-slot";
    let previous: CreatorPlaybarSlots | undefined;
    let transportPosition: { bar: HTMLElement; center: HTMLElement } | undefined;
    function alignTransport() {
      if (!transportPosition) return;
      const { bar, center } = transportPosition;
      const offset = bar.getBoundingClientRect().top - center.getBoundingClientRect().top - center.clientTop;
      center.style.setProperty("--lyssna-editor-divider", `${offset}px`);
    }
    const transportObserver = new view.ResizeObserver(alignTransport);

    function observeTransport(bar?: HTMLElement, center?: HTMLElement) {
      if (transportPosition?.bar === bar && transportPosition?.center === center) return;
      transportObserver.disconnect();
      transportPosition?.center.style.removeProperty("--lyssna-editor-divider");
      transportPosition = bar && center ? { bar, center } : undefined;
      if (!transportPosition) return;
      transportObserver.observe(transportPosition.bar);
      transportObserver.observe(transportPosition.center);
      alignTransport();
    }

    function sync() {
      const bar = document.querySelector<HTMLElement>(playbarSelector);
      const controls = bar?.querySelector<HTMLElement>('[data-testid="player-controls"], .player-controls');
      const center = controls?.closest<HTMLElement>(".main-nowPlayingBar-center, [data-npb-secondary]") ?? controls?.parentElement;
      const fullscreen = document.fullscreenElement;
      if (!bar || !center || (fullscreen && !fullscreen.contains(bar))) {
        observeTransport();
        dock.remove();
        speed.remove();
        play.remove();
        if (previous) setSlots(previous = undefined);
        return;
      }
      if (dock.parentElement !== center) center.append(dock);
      observeTransport(bar, center);
      const widget = bar.querySelector<HTMLElement>(
        '[data-testid="now-playing-widget-v2"], [data-testid="now-playing-widget"], .main-nowPlayingWidget-nowPlaying',
      );
      if (widget && speed.parentElement !== widget) widget.append(speed);
      if (!widget) speed.remove();
      const nativePlay = controls?.querySelector(playSelector);
      if (nativePlay && nativePlay.previousElementSibling !== play) nativePlay.before(play);
      if (!nativePlay) play.remove();
      const next = {
        wave,
        speed: widget ? speed : undefined,
        play: nativePlay ? play : undefined,
        spectrogram: bar.querySelector<HTMLElement>(".lyssna-editor-spectrogram-slot") ?? undefined,
        transport: controls ?? undefined,
      };
      if (!previous || previous.speed !== next.speed || previous.play !== next.play ||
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
      speed.remove();
      play.remove();
    };
  }, [view, open]);
  useLayoutEffect(() => {
    slots?.wave?.classList.toggle("reduce-motion", reduceMotion);
  }, [slots, reduceMotion]);
  return slots;
}
