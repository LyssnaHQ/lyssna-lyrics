import { useEffect, useState } from "react";
import { recordedTileBounds, savedAudioCleared, type RecordingUpdate } from "./captured-replay";
import { readRecordedWaveform } from "./recorded-spectrum";
import { recordedAudioSaved } from "./spotify-capture";
import { displayWaveformPeaks } from "./waveform-peaks";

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

    const publish = () => {
      if (controller.signal.aborted) return;
      if (!tiles.size) { setWaveform(undefined); return; }
      const peaks = new Uint16Array(buckets);
      const bucketsPerSecond = buckets * 1000 / duration;
      for (const [second, values] of tiles) {
        for (let bin = 0; bin < values.length; bin++) {
          const peak = values[bin];
          if (!peak) continue;
          const first = Math.floor((second + bin / values.length) * bucketsPerSecond);
          const last = Math.min(buckets, Math.ceil((second + (bin + 1) / values.length) * bucketsPerSecond));
          for (let index = first; index < last; index++) peaks[index] = Math.max(peaks[index], peak);
        }
      }
      setWaveform({ uri, duration, buckets, peaks: displayWaveformPeaks(peaks) });
    };

    const refresh = async () => {
      if (reading) return;
      reading = true;
      let changed = false;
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
          changed = true;
        }
      } finally {
        reading = false;
        if (changed) publish();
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
      publish();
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
