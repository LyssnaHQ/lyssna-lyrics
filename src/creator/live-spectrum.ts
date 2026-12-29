import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ignoreFailure } from "../ignore-failure";
import { listen } from "../listen";
import { useCreatorEnvironment } from "./environment";
import { recordedCoverage, savedAudioCleared, type RecordingUpdate } from "./captured-replay";
import { readRecordedSpectrumTile } from "./recorded-spectrum";
import { recordedAudioSaved } from "./spotify-capture";
import { LIVE_TILE_MS, liveFormats, liveSpectrumCleared, mergeLiveTile, readLiveTile } from "./spectrum-storage";
import type { TimingSpectrumTile } from "./spectrum-timing";

async function readCreatorSpectrumTile(uri: string, index: number, signal: AbortSignal, voice: boolean,
  formats: ReturnType<typeof liveFormats>) {
  if (voice) return readRecordedSpectrumTile(uri, index, signal, 512, 256, true);
  const [recorded, legacy] = await Promise.all([
    readRecordedSpectrumTile(uri, index, signal).catch(ignoreFailure),
    formats.then(sources => readLiveTile(uri, index, sources)).catch(ignoreFailure),
  ]);
  signal.throwIfAborted();
  return recorded && legacy ? mergeLiveTile(recorded, legacy) : recorded ?? legacy;
}

export function useLiveSpectrum(uri: string, preferVoice = false) {
  const { capture, view } = useCreatorEnvironment();
  const status = useSyncExternalStore(capture.subscribe, () => capture.state().status);
  const [hasSaved, setHasSaved] = useState(false);
  const [recordedUri, setRecordedUri] = useState<string>();
  const hasRecorded = recordedUri === uri;
  const voice = preferVoice && (hasRecorded || status === "live");
  const [loading, setLoading] = useState(false);
  const [, redraw] = useState(0);
  const [cache] = useState(() => ({ tiles: new Map<number, TimingSpectrumTile>(), revision: 0 }));
  const { tiles } = cache;
  const visible = useRef({ first: 0, last: -1 });
  const refresh = useRef<() => void>(undefined);

  useLayoutEffect(() => {
    const controller = new AbortController();
    tiles.clear();
    const loaded = new Set<number>();
    redraw(++cache.revision);
    let generation = 0;
    let working = false;
    let version = 0;
    let audioSaved = false;
    let formats = liveFormats(uri);
    const checkSaved = () => {
      const attempt = ++generation;
      void Promise.all([
        formats,
        recordedCoverage(uri).catch(ignoreFailure),
      ]).then(([legacy, audio]) => {
        if (controller.signal.aborted || attempt !== generation) return;
        setRecordedUri(audio?.frames || audioSaved ? uri : undefined);
        setHasSaved(!!legacy?.length || !!audio?.frames || audioSaved);
      });
    };
    const nextTile = () => {
      const { first, last } = visible.current;
      for (let index = first; index <= last; index++) if (!loaded.has(index)) return index;
    };
    const trimTiles = () => {
      if (tiles.size <= 32 && loaded.size <= 32) return;
      const { first, last } = visible.current;
      // Evict decoded tiles first, then any remaining empty reads.
      // Deleting from a Map or Set preserves the order of the other entries.
      for (const entries of [tiles.keys(), loaded]) {
        for (const index of entries) {
          if (index >= first && index <= last) continue;
          if (tiles.delete(index)) cache.revision++;
          loaded.delete(index);
          if (tiles.size <= 32 && loaded.size <= 32) return;
        }
      }
    };
    const drawVisible = async () => {
      if (working || nextTile() === undefined) return;
      working = true;
      setLoading(true);
      try {
        let index: number | undefined;
        while (!controller.signal.aborted && (index = nextTile()) !== undefined) {
          loaded.add(index);
          const attempt = generation;
          const tile = await readCreatorSpectrumTile(uri, index, controller.signal, voice, formats);
          if (controller.signal.aborted || attempt !== generation) continue;
          if (tile) {
            const { levels, filled } = tile;
            tiles.set(index, {
              index, data: levels, columns: filled.length,
              rows: levels.length / filled.length, filled, revision: ++version,
            });
            redraw(++cache.revision);
          }
          trimTiles();
        }
      } finally {
        working = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    refresh.current = () => void drawVisible().catch(ignoreFailure);
    const cleared = (event: Event) => {
      const removed = (event as CustomEvent<string | undefined>).detail;
      if (removed && removed !== uri) return;
      if (event.type === savedAudioCleared) audioSaved = false;
      else formats = liveFormats(uri);
      tiles.clear();
      loaded.clear();
      checkSaved();
      redraw(++cache.revision);
      refresh.current?.();
    };
    const saved = (event: Event) => {
      const update = (event as CustomEvent<RecordingUpdate>).detail;
      if (update.uri !== uri) return;
      audioSaved = true;
      setRecordedUri(uri);
      setHasSaved(true);
      if (update.seconds) {
        for (const second of update.seconds) {
          // The FFT window can straddle a five-second tile boundary.
          const first = Math.max(0, Math.floor((second * 1000 - 1) / LIVE_TILE_MS));
          const last = Math.floor((second + 1) * 1000 / LIVE_TILE_MS);
          for (let index = first; index <= last; index++) loaded.delete(index);
        }
      } else loaded.clear();
      refresh.current?.();
    };
    const offLegacy = listen(view, liveSpectrumCleared, cleared);
    const offAudio = listen(view, savedAudioCleared, cleared);
    const offSave = listen(view, recordedAudioSaved, saved);
    checkSaved();
    refresh.current();
    return () => {
      controller.abort();
      refresh.current = undefined;
      offLegacy();
      offAudio();
      offSave();
    };
  }, [uri, view, voice, cache, tiles]);

  const load = useCallback((first: number, last: number) => {
    visible.current = { first, last };
    refresh.current?.();
    return () => { visible.current = { first: 0, last: -1 }; };
  }, []);

  return {
    status, hasSaved, hasRecorded, voice, loading, tiles, revision: cache.revision, load,
  };
}
