import { ignoreFailure } from "../ignore-failure";
import { useEffect, useMemo, useState } from "react";
import type { CreatorEnvironmentValue } from "./environment";
import type { Track } from "./types";
import { recordedTileBounds, savedAudioCleared, type RecordingUpdate } from "./captured-replay";
import { readRecordedWaveform } from "./recorded-spectrum";
import { recordedAudioSaved } from "./spotify-capture";
import { displayWaveformPeaks } from "./waveform-peaks";

const buckets = 2400;

function updatePeaks(peaks: Uint16Array, tiles: Map<number, Uint16Array>, bucketsPerSecond: number,
  firstSecond: number, lastSecond: number) {
  // A replacement can lower a peak. Rebuild complete buckets, including
  // neighboring tiles that overlap either edge of the changed interval.
  const from = Math.floor(firstSecond * bucketsPerSecond);
  const to = Math.min(peaks.length, Math.ceil((lastSecond + 1) * bucketsPerSecond));
  peaks.fill(0, from, to);
  for (const [second, values] of tiles) {
    if (second * bucketsPerSecond >= to || (second + 1) * bucketsPerSecond <= from) continue;
    for (let bin = 0; bin < values.length; bin++) {
      const peak = values[bin];
      if (!peak) continue;
      const first = Math.floor((second + bin / values.length) * bucketsPerSecond);
      const last = Math.min(peaks.length, Math.ceil((second + (bin + 1) / values.length) * bucketsPerSecond));
      for (let index = first; index < last; index++) peaks[index] = Math.max(peaks[index], peak);
    }
  }
}

function useRecordedWaveform(uri: string | undefined, duration: number | undefined) {
  const [waveform, setWaveform] = useState<{ uri: string; duration: number; peaks: Uint8Array }>();
  useEffect(() => {
    setWaveform(undefined);
    if (!uri || !duration || duration <= 0) return;
    const initial = new AbortController();
    let controller = initial;
    const tiles = new Map<number, Uint16Array>();
    const pending = new Set<number>();
    const lastSecond = Math.ceil(duration / 1000) - 1;
    let reading = false;

    const bucketsPerSecond = buckets * 1000 / duration;
    let peaks: Uint16Array | undefined;
    const publish = (from: number, to: number) => {
      if (!tiles.size) {
        peaks = undefined;
        setWaveform(undefined);
        return;
      }
      peaks ??= new Uint16Array(buckets);
      updatePeaks(peaks, tiles, bucketsPerSecond, from, to);
      setWaveform({ uri, duration, peaks: displayWaveformPeaks(peaks) });
    };

    const refresh = async () => {
      if (reading) return;
      reading = true;
      let changedFrom = Infinity;
      let changedTo = -1;
      try {
        for (let first = pending.values().next().value; first !== undefined && !controller.signal.aborted;
          first = pending.values().next().value) {
          let last = first;
          // Worker requests span at most 16 seconds. Leave the rest of the queue untouched.
          for (let second = first; second < first + 16 && pending.size; second++) {
            if (pending.delete(second)) last = second;
          }
          const { signal } = controller;
          const result = await readRecordedWaveform(uri, first, last, signal).catch(ignoreFailure);
          if (!result || signal.aborted) continue;
          for (let second = first; second <= last; second++) tiles.delete(second);
          for (const tile of result) tiles.set(tile.index, tile.peaks);
          changedFrom = Math.min(changedFrom, first);
          changedTo = Math.max(changedTo, last);
        }
      } finally {
        reading = false;
        if (changedFrom <= changedTo && !controller.signal.aborted) publish(changedFrom, changedTo);
      }
    };
    const saved = (event: Event) => {
      const update = (event as CustomEvent<RecordingUpdate>).detail;
      if (update.uri !== uri) return;
      for (const second of update.seconds) if (second >= 0 && second <= lastSecond) pending.add(second);
      void refresh();
    };
    const cleared = (event: Event) => {
      const removed = (event as CustomEvent<string | undefined>).detail;
      if (removed && removed !== uri) return;
      controller.abort();
      controller = new AbortController();
      pending.clear();
      tiles.clear();
      peaks = undefined;
      setWaveform(undefined);
    };
    // The recorder publishes on the main window even when the editor is popped out.
    window.addEventListener(recordedAudioSaved, saved);
    window.addEventListener(savedAudioCleared, cleared);
    void recordedTileBounds(uri).then((bounds) => {
      if (!bounds || initial.signal.aborted) return;
      for (let second = bounds.first; second <= Math.min(bounds.last, lastSecond); second++) pending.add(second);
      void refresh();
    }).catch(ignoreFailure);
    return () => {
      controller.abort();
      window.removeEventListener(recordedAudioSaved, saved);
      window.removeEventListener(savedAudioCleared, cleared);
    };
  }, [uri, duration]);
  return waveform?.uri === uri && waveform?.duration === duration ? waveform?.peaks : undefined;
}

// Zero means the recorder has no data for that bucket. Keep captured silence.
function fillMissingPeaks(recorded?: Uint8Array, fallback?: Uint8Array) {
  if (!recorded) return fallback ?? null;
  if (!fallback?.length || !recorded.includes(0)) return recorded;
  const merged = recorded.slice();
  const length = Math.min(merged.length, fallback.length);
  for (let i = 0; i < length; i++) {
    if (!merged[i]) merged[i] = fallback[i];
  }
  return merged;
}

export function useCreatorWaveform(slot: HTMLElement | null | undefined, track: Track | undefined,
  { waveform, spectrumAudioUri }: CreatorEnvironmentValue) {
  const uri = track?.uri;
  const [fallback, setFallback] = useState<{ uri: string; values: Uint8Array }>();
  const recorded = useRecordedWaveform(slot && uri !== spectrumAudioUri ? uri : undefined, track?.duration_ms);
  useEffect(() => {
    if (!slot || !uri) return;
    let current = true;
    waveform(uri, buckets)
      .then(values => { if (current) setFallback({ uri, values }); })
      .catch(ignoreFailure);
    return () => { current = false; };
  }, [slot, uri, waveform]);

  return useMemo(() => fillMissingPeaks(recorded, fallback && fallback.uri === uri ? fallback.values : undefined),
    [recorded, fallback, uri]);
}
