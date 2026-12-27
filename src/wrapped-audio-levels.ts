import { clamp01 } from "./unit-interval";
import { ignoreFailure } from "./ignore-failure";
import { useEffect, type RefObject } from "react";
import { createSpectrumAnalyser } from "./creator/spectrum-analysis";

export type WrappedAudioLevels = (bands: Float32Array) => boolean;
export type WrappedAudioMeter = RefObject<WrappedAudioLevels | undefined>;

async function readAudio(source: Blob | string, signal: AbortSignal) {
  if (source instanceof Blob) return source.arrayBuffer();
  const response = await fetch(source, { credentials: "omit", signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) });
  if (!response.ok) throw new Error("Wrapped audio is unavailable.");
  const length = Number(response.headers.get("Content-Length"));
  // The player already streams the original URL. Only read small files for analysis.
  if (!length || length > 8 * 1024 * 1024) {
    void response.body?.cancel().catch(ignoreFailure);
    throw new Error("Wrapped audio is too large to analyse locally.");
  }
  return response.arrayBuffer();
}

export function useWrappedAudioLevels(
  media: RefObject<HTMLMediaElement | null>, source: Blob | string | undefined, meter?: WrappedAudioMeter,
) {
  useEffect(() => {
    const element = media.current;
    if (!meter || !source || !element) return;
    const operation = new AbortController();
    let read: WrappedAudioLevels | undefined;
    void (async () => {
      const bytes = await readAudio(source, operation.signal);
      operation.signal.throwIfAborted();
      const buffer = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(bytes);
      if (operation.signal.aborted) return;
      const left = buffer.getChannelData(0);
      const right = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0);
      let analyse: ReturnType<typeof createSpectrumAnalyser> | undefined;
      read = output => {
        if (element.paused || element.ended || element.muted || element.seeking || !element.volume ||
          element.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return false;
        analyse ??= createSpectrumAnalyser(buffer.sampleRate, output.length);
        analyse(left, right, Math.round(element.currentTime * buffer.sampleRate), output);
        for (let i = 0; i < output.length; i++) {
          const db = 20 * Math.log10(output[i] * element.volume);
          output[i] = clamp01((db + 76) / 54);
        }
        return true;
      };
      meter.current = read;
    })().catch(() => { /* Playback does not depend on analysis. */ });
    return () => { operation.abort(); if (meter.current === read) meter.current = undefined; };
  }, [media, source, meter]);
}
