import { useEffect, useState } from "react";
import { recordedTileBounds, savedAudioCleared, type RecordingUpdate } from "./captured-replay";
import { readRecordedWaveform } from "./recorded-spectrum";
import { recordedAudioSaved } from "./spotify-capture";
import { displayWaveformPeaks } from "./waveform-peaks";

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

export function useRecordedWaveform(uri: string | undefined, duration: number | undefined, buckets: number) {
  const [waveform, setWaveform] = useState<{ uri: string; duration: number; buckets: number; peaks: Uint8Array }>();
  useEffect(() => {
    setWaveform(undefined);
    if (!uri || !duration || duration <= 0) return;
    const controller = new AbortController();
    const tiles = new Map<number, Uint16Array>();
    const pending = new Set<number>();
    const lastSecond = Math.ceil(duration / 1000) - 1;
    let generation = 0;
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
      setWaveform({ uri, duration, buckets, peaks: displayWaveformPeaks(peaks) });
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
          const attempt = generation;
          const result = await readRecordedWaveform(uri, first, last, controller.signal).catch(() => undefined);
          if (!result || attempt !== generation) continue;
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
      generation++;
      pending.clear();
      tiles.clear();
      peaks = undefined;
      setWaveform(undefined);
    };
    // The recorder publishes on the main window even when the editor is popped out.
    window.addEventListener(recordedAudioSaved, saved);
    window.addEventListener(savedAudioCleared, cleared);
    void recordedTileBounds(uri).then((bounds) => {
      if (!bounds || generation || controller.signal.aborted) return;
      for (let second = bounds.first; second <= Math.min(bounds.last, lastSecond); second++) pending.add(second);
      void refresh();
    }).catch(() => {});
    return () => {
      controller.abort();
      window.removeEventListener(recordedAudioSaved, saved);
      window.removeEventListener(savedAudioCleared, cleared);
    };
  }, [uri, duration, buckets]);
  return waveform?.uri === uri && waveform?.duration === duration && waveform?.buckets === buckets ? waveform.peaks : undefined;
}
