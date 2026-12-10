import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { frameDue } from "../lyssna/frame-cap";
import type { RecordingFormat } from "./recording-export";
import type { SpotifyCapture } from "./spotify-capture";
import type { TapFit } from "./beat-tempo";
import type { TempoAnalysis } from "./beat-analysis";
import type { DiagnosticFields } from "../diagnostics";

export type RecordingStatus = {
  percent: number;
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
  read: (at?: number, timing?: DiagnosticFields) => number;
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

export function useCreatorClock(playing: boolean, offset: number, { enabled = true, boundaries, frameInterval }: {
  enabled?: boolean; boundaries?: number[]; frameInterval?: number;
} = {}) {
  const { read } = useCreatorEnvironment();
  const [position, setPosition] = useState(() => read() + offset);
  const last = useRef<{ boundaries: number[]; offset: number; index: number }>(undefined);
  useLayoutEffect(() => {
    if (!enabled) return;
    last.current = undefined;
    setPosition(read() + offset);
  }, [enabled, offset, read]);
  useCreatorTick(playing, enabled, (raw) => {
    const next = raw + offset;
    if (boundaries) {
      let from = 0;
      let to = boundaries.length;
      while (from < to) {
        const middle = (from + to) >>> 1;
        if (boundaries[middle] <= next) from = middle + 1;
        else to = middle;
      }
      const previous = last.current;
      if (previous?.boundaries === boundaries && previous.offset === offset && previous.index === from) return;
      last.current = { boundaries, offset, index: from };
    }
    setPosition(next);
  }, frameInterval);
  return position;
}
