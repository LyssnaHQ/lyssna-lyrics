import { createContext, type RefObject, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { frameDue } from "../lyssna/frame-cap";
import type { RecordingFormat } from "./recording-export";
import type { SpotifyCapture } from "./spotify-capture";
import type { TapFit } from "./beat-tempo";
import type { TempoAnalysis } from "./beat-analysis";
import type { DiagnosticFields } from "../diagnostics";

export type RecordingStatus = {
  percent: number;
  isLegacy?: boolean;
  legacyPercent?: number;
  deleting: boolean;
  message?: string;
  start?(): void;
  stop?(): void;
  skipToMissing?(): Promise<boolean>;
  returnToSpotify?(): void;
  remove(): Promise<void>;
  exportAudio(format: RecordingFormat): Promise<void>;
};

export type CreatorScrub = {
  preview(position: number): void;
  finish(position?: number): void;
};

export type CreatorEnvironmentValue = {
  root: HTMLElement;
  portal: HTMLElement;
  view: Window & typeof globalThis;
  editorScale: number;
  read: (at?: number, timing?: DiagnosticFields, purpose?: "tap") => number;
  isAuditioning: () => boolean;
  seekRevision: () => number;
  watchPosition(listener: () => void): () => void;
  capture: SpotifyCapture;
  recording?: RecordingStatus;
  replayAvailable: boolean;
  replayCaptured: (rate: number) => void;
  spectrumKey: string;
  spectrumAudioUri?: string;
  recordedAudioMs: number;
  openAudio: () => void;
  manageStoredData(trigger: HTMLElement | null): void;
  waveform: (uri: string, buckets: number) => Promise<Uint8Array>;
  spectrogram: (uri: string, from: number, to: number, columns: number, rows: number, signal: AbortSignal, voice?: boolean) => Promise<Uint16Array>;
  findTempos: (uri: string, duration: number, hint: TapFit | undefined, signal: AbortSignal) => Promise<TempoAnalysis>;
  playbackRate: number;
  transportPlaying: boolean;
  playbackVolume: number;
  playClip: (uri: string, start: number, end: number) => void;
  beginScrub: (uri: string) => CreatorScrub | undefined;
};

export const CreatorEnvironment = createContext<CreatorEnvironmentValue>(null!);
export const useCreatorEnvironment = () => useContext(CreatorEnvironment);

export function useCreatorMenuDismiss(open: boolean, close: () => void,
  menu: RefObject<HTMLElement | null>, trigger?: RefObject<HTMLElement | null>) {
  const { view } = useCreatorEnvironment();
  const latest = useRef(close);
  latest.current = close;
  useLayoutEffect(() => {
    if (!open) return;
    const dismiss = () => latest.current();
    const outside = (event: Event) => {
      // Pointer clicks were handled at press time, before a possible text selection.
      if (event instanceof view.MouseEvent && event.type === "click" && event.detail > 0) return;
      // Capture across Spotify, the editor shadow root and playbar portals.
      const path = event.composedPath();
      if (menu.current && path.includes(menu.current)) return;
      if (trigger?.current && path.includes(trigger.current)) return;
      dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      dismiss();
    };
    view.addEventListener("pointerdown", outside, true);
    view.addEventListener("click", outside, true);
    view.addEventListener("keydown", escape, true);
    view.addEventListener("blur", dismiss);
    return () => {
      view.removeEventListener("pointerdown", outside, true);
      view.removeEventListener("click", outside, true);
      view.removeEventListener("keydown", escape, true);
      view.removeEventListener("blur", dismiss);
    };
  }, [open, view, menu, trigger]);
}

export const IS_MAC = /Mac/i.test(navigator.platform);
export const MODIFIER = IS_MAC ? "Cmd" : "Ctrl";

export function useCreatorTick(playing: boolean, enabled: boolean, onPosition: (position: number) => void, frameInterval = 15) {
  const { view, read, watchPosition } = useCreatorEnvironment();
  const callback = useRef(onPosition);
  useLayoutEffect(() => { callback.current = onPosition; });
  useEffect(() => {
    if (!enabled) return;
    const update = () => callback.current(read());
    const unwatch = watchPosition(update);
    update();
    if (!playing) {
      const timer = view.setInterval(update, 100);
      return () => { view.clearInterval(timer); unwatch(); };
    }
    let frame = 0;
    let last = view.performance.now();
    const tick = (time: number) => {
      if (time - last >= frameInterval && frameDue(last, time)) {
        last = time;
        update();
      }
      frame = view.requestAnimationFrame(tick);
    };
    frame = view.requestAnimationFrame(tick);
    return () => { view.cancelAnimationFrame(frame); unwatch(); };
  }, [playing, enabled, view, read, watchPosition, frameInterval]);
}

export function useCreatorDisplayOffset(playing: boolean, offset: number, tapOffset: number) {
  const { isAuditioning } = useCreatorEnvironment();
  return useCallback(() => offset + (playing && tapOffset !== 0 && !isAuditioning() ? tapOffset : 0),
    [isAuditioning, offset, playing, tapOffset]);
}

type CreatorClockOptions = {
  enabled?: boolean; boundaries?: number[]; frameInterval?: number; tapOffset?: number;
};

export function useCreatorClock(playing: boolean, offset: number, options?: CreatorClockOptions) {
  return useCreatorClockState(playing, offset, options).position;
}

export function useCreatorClockState(playing: boolean, offset: number,
  { enabled = true, boundaries, frameInterval, tapOffset = 0 }: CreatorClockOptions = {}) {
  const { read } = useCreatorEnvironment();
  const displayOffset = useCreatorDisplayOffset(playing, offset, tapOffset);
  const [position, setPosition] = useState(() => read() + displayOffset());
  const last = useRef<{ boundaries: number[]; offset: number; index: number }>(undefined);
  useLayoutEffect(() => {
    if (!enabled) return;
    last.current = undefined;
    setPosition(read() + displayOffset());
  }, [displayOffset, enabled, read]);
  useCreatorTick(playing, enabled, (raw) => {
    const adjustment = displayOffset();
    const next = raw + adjustment;
    if (boundaries) {
      let from = 0;
      let to = boundaries.length;
      while (from < to) {
        const middle = (from + to) >>> 1;
        if (boundaries[middle] <= next) from = middle + 1;
        else to = middle;
      }
      const previous = last.current;
      if (previous?.boundaries === boundaries && previous.offset === adjustment && previous.index === from) return;
      last.current = { boundaries, offset: adjustment, index: from };
    }
    setPosition(next);
  }, frameInterval);
  const showTap = useCallback((tapMs: number) => {
    if (!playing || !enabled) return;
    // The previous position can be cached for an entire word. Refresh in
    // the same render as the edit, without advancing to a future snapped beat.
    last.current = undefined;
    setPosition(tapMs - offset - tapOffset + displayOffset());
  }, [playing, enabled, offset, tapOffset, displayOffset]);
  return { position, showTap };
}
