import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useCreatorEnvironment } from "./environment";
import { recordedCoverage, savedAudioCleared, type RecordingUpdate } from "./captured-replay";
import { readCreatorSpectrumTile } from "./recorded-spectrum";
import { recordedAudioSaved } from "./spotify-capture";
import { hasLiveSpectrum, LIVE_TILE_MS, liveSpectrumCleared, type LiveTile } from "./spectrum-storage";

type BufferedTile = { tile: LiveTile; revision: number };

export function useLiveSpectrum(uri: string, canCapture: boolean) {
  const { capture, view } = useCreatorEnvironment();
  const state = useSyncExternalStore(capture.subscribe, capture.state);
  const [hasSaved, setHasSaved] = useState(false);
  const [loading, setLoading] = useState(false);
  const [, redraw] = useState(0);
  const tiles = useRef(new Map<number, BufferedTile>());
  const loaded = useRef(new Set<number>());
  const visible = useRef({ first: 0, last: -1 });
  const refresh = useRef<() => void>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let generation = 0;
    let working = false;
    let version = 0;
    let audioSaved = false;
    const checkSaved = () => {
      const attempt = ++generation;
      void Promise.all([
        hasLiveSpectrum(uri).catch(() => false),
        recordedCoverage(uri).catch(() => undefined),
      ]).then(([legacy, audio]) => {
        if (!controller.signal.aborted && attempt === generation) setHasSaved(legacy || !!audio?.frames || audioSaved);
      });
    };
    const nextTile = () => {
      const { first, last } = visible.current;
      for (let index = first; index <= last; index++) if (!loaded.current.has(index)) return index;
    };
    const trimTiles = () => {
      const { first, last } = visible.current;
      for (const index of new Set([...tiles.current.keys(), ...loaded.current])) {
        if (tiles.current.size <= 32 && loaded.current.size <= 32) break;
        if (index >= first && index <= last) continue;
        tiles.current.delete(index);
        loaded.current.delete(index);
      }
    };
    const drawVisible = async () => {
      if (working || nextTile() === undefined) return;
      working = true;
      setLoading(true);
      try {
        let index: number | undefined;
        while (!controller.signal.aborted && (index = nextTile()) !== undefined) {
          loaded.current.add(index);
          const attempt = generation;
          const tile = await readCreatorSpectrumTile(uri, index, controller.signal);
          if (attempt !== generation) continue;
          if (tile) {
            tiles.current.set(index, { tile, revision: ++version });
            redraw((value) => value + 1);
          }
          trimTiles();
        }
      } finally {
        working = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    refresh.current = () => void drawVisible().catch(() => {});
    const cleared = (event: Event) => {
      const removed = (event as CustomEvent<string | undefined>).detail;
      if (removed && removed !== uri) return;
      if (event.type === savedAudioCleared) audioSaved = false;
      tiles.current.clear();
      loaded.current.clear();
      checkSaved();
      redraw((value) => value + 1);
      refresh.current?.();
    };
    const saved = (event: Event) => {
      const update = (event as CustomEvent<RecordingUpdate>).detail;
      if (update.uri !== uri) return;
      audioSaved = true;
      setHasSaved(true);
      if (update.seconds) {
        for (const second of update.seconds) {
          // The FFT window can straddle a five-second tile boundary.
          const first = Math.max(0, Math.floor((second * 1000 - 1) / LIVE_TILE_MS));
          const last = Math.floor((second + 1) * 1000 / LIVE_TILE_MS);
          for (let index = first; index <= last; index++) loaded.current.delete(index);
        }
      } else loaded.current.clear();
      refresh.current?.();
    };
    view.addEventListener(liveSpectrumCleared, cleared);
    view.addEventListener(savedAudioCleared, cleared);
    view.addEventListener(recordedAudioSaved, saved);
    checkSaved();
    return () => {
      controller.abort();
      refresh.current = undefined;
      view.removeEventListener(liveSpectrumCleared, cleared);
      view.removeEventListener(savedAudioCleared, cleared);
      view.removeEventListener(recordedAudioSaved, saved);
    };
  }, [uri, view]);

  const load = useCallback((first: number, last: number) => {
    visible.current = { first, last };
    refresh.current?.();
    return () => { visible.current = { first: 0, last: -1 }; };
  }, []);

  return {
    status: state.status,
    message: state.message,
    sharePrompt: capture.sharePrompt, hasSaved, loading, tiles: tiles.current, load,
    start: () => { if (canCapture) return capture.start(uri); },
    stop: capture.stop,
  };
}
