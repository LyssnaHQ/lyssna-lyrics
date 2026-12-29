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
    formats.then(sources => signal.aborted ? undefined : readLiveTile(uri, index, sources)).catch(ignoreFailure),
  ]);
  if (signal.aborted) return;
  return recorded && legacy ? mergeLiveTile(recorded, legacy) : recorded ?? legacy;
}

export function useLiveSpectrum(track: string, preferVoice = false, localAudio = false) {
  const { capture, view } = useCreatorEnvironment();
  const status = useSyncExternalStore(capture.subscribe, () => capture.state().status);
  // Open storage on first use. Keep watching an existing cache for
  // edits while the same track temporarily uses local audio.
  const [watchedUri, setWatchedUri] = useState<string>();
  const uri = !localAudio || watchedUri === track ? track : undefined;
  const [hasSaved, setHasSaved] = useState(false);
  const [recordedUri, setRecordedUri] = useState<string>();
  const hasRecorded = !!uri && recordedUri === uri;
  const voice = preferVoice && (hasRecorded || status === "live");
  const [loading, setLoading] = useState(false);
  const [, redraw] = useState(0);
  const [cache] = useState(() => ({ tiles: new Map<number, TimingSpectrumTile>(), revision: 0 }));
  const { tiles } = cache;
  const visible = useRef({ first: 0, last: -1 });
  const refresh = useRef<() => void>(undefined);

  useLayoutEffect(() => {
    tiles.clear();
    setWatchedUri(uri);
    if (!uri) {
      setHasSaved(false);
      setRecordedUri(undefined);
      setLoading(false);
      return;
    }
    const loaded = new Set<number>();
    redraw(++cache.revision);
    let generation = 0;
    let pending: { index: number; controller: AbortController } | undefined;
    let version = 0;
    let audioSaved = false;
    let formats = liveFormats(uri);
    const checkSaved = () => {
      const attempt = ++generation;
      void Promise.all([
        formats,
        recordedCoverage(uri).catch(ignoreFailure),
      ]).then(([legacy, audio]) => {
        if (attempt !== generation) return;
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
      if (pending) {
        const { index, controller } = pending;
        const { first, last } = visible.current;
        if (index >= first && index <= last && loaded.has(index)) return;
        // Let a seek or edit start immediately. The old legacy read may
        // still be waiting on storage, but must not publish stale data.
        loaded.delete(index);
        controller.abort();
        pending = undefined;
      }
      let index = nextTile();
      if (index === undefined) {
        setLoading(false);
        return;
      }
      const controller = new AbortController();
      setLoading(true);
      try {
        do {
          pending = { index, controller };
          loaded.add(index);
          const tile = await readCreatorSpectrumTile(uri, index, controller.signal, voice, formats).catch(ignoreFailure);
          if (controller.signal.aborted) return;
          if (tile) {
            const { levels, filled } = tile;
            tiles.set(index, {
              index, data: levels, columns: filled.length,
              rows: levels.length / filled.length, filled, revision: ++version,
            });
            redraw(++cache.revision);
          }
          trimTiles();
        } while ((index = nextTile()) !== undefined);
      } finally {
        if (!controller.signal.aborted) {
          pending = undefined;
          setLoading(false);
        }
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
      generation++;
      pending?.controller.abort();
      refresh.current = undefined;
      offLegacy();
      offAudio();
      offSave();
    };
  }, [uri, view, voice, cache, tiles]);

  const load = useCallback((first: number, last: number) => {
    visible.current = { first, last };
    refresh.current?.();
    return () => {
      visible.current = { first: 0, last: -1 };
      // React can replace this range in the same turn. Cancel a hidden
      // plot only if the replacement has not requested another range.
      queueMicrotask(() => { if (visible.current.last < 0) refresh.current?.(); });
    };
  }, []);

  return {
    status, hasSaved, hasRecorded, voice, loading, tiles, revision: cache.revision, load,
  };
}
