import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Host } from "./host";
import { setTimeLabel } from "./time-label";
import { clock, watchPosition } from "./playback";

type SeekState = {
  position: number;
  held?: number;
  pending?: number;
  page?: HTMLElement | null;
  paint?: () => void;
};

// The range owns its value. React handles duration and disabled state.
// Keep following the player during a drag so cancelling restores the latest
// position, even if the user paused or Spotify advanced in the meantime.
export function useSeekBar(host: Host, playing: boolean, view: Window, read = host.position, trackId?: string) {
  const input = useRef<HTMLInputElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const elapsed = useRef<HTMLTimeElement>(null);
  const [duration, setDuration] = useState(host.duration);
  const state = useRef<SeekState>({ position: 0 }).current;

  function hold(value = state.position) {
    if (state.held === undefined && fill.current) {
      state.page = input.current?.closest<HTMLElement>(".lyrics-page");
      if (state.page) state.page.dataset.seeking = "true";
    }
    state.held = value;
    state.paint?.();
  }

  function change(event: { target: HTMLInputElement }) {
    state.pending = event.target.valueAsNumber;
    hold(state.pending);
  }

  function release() {
    const target = state.pending;
    if (state.page) delete state.page.dataset.seeking;
    state.page = null;
    state.held = state.pending = undefined;
    state.paint?.();
    return target;
  }

  useLayoutEffect(() => {
    const slider = input.current!;
    const bar = fill.current;
    const label = elapsed.current!;
    let previous: number | undefined;
    let second: number | undefined;
    state.paint = () => {
      const length = host.duration();
      if (length !== duration) return setDuration(length);
      const value = Math.min(state.held ?? state.position, duration);
      const shown = bar ? value : Math.max(0, value);
      if (shown === previous) return;
      // A native drag already set the input. Only write it back if clamped.
      if ((previous !== undefined && state.held === undefined) || slider.valueAsNumber !== shown) slider.value = String(shown);
      previous = shown;
      if (bar) bar.style.translate = `${shown / Math.max(1, duration) * 100 - 100}%`;
      else slider.style.setProperty("--range", `${100 * shown / (duration || 1)}%`);
      const seconds = Math.floor(shown / 1000);
      if (seconds !== second) {
        second = seconds;
        setTimeLabel(label, clock(shown));
      }
    };
    return () => { state.paint = undefined; };
  }, [duration, host, state]);

  useLayoutEffect(() => () => { release(); }, [trackId]);
  useLayoutEffect(() => {
    state.position = read();
    state.paint?.();
  });
  useEffect(() => watchPosition(host, playing, view, read, 1000 / 30, next => {
    state.position = next;
    state.paint?.();
  }), [host, playing, view, read, state]);
  return { input, fill, elapsed, duration, hold, change, release };
}
