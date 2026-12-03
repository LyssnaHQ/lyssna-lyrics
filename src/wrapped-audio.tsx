import { useEffect, useRef } from "react";
import type { Host } from "./host";
import { useWrappedAudioLevels, type WrappedAudioMeter } from "./wrapped-audio-levels";

export function WrappedClipAudio({ url, host, playing, beforePlay, meter }: {
  url: string;
  host: Host;
  playing: boolean;
  beforePlay: () => Promise<void> | undefined;
  meter?: WrappedAudioMeter;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  useWrappedAudioLevels(ref, url, meter);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const syncVolume = (level: number) => {
      element.volume = Number.isFinite(level) && level >= 0 && level <= 1 ? .7 * level ** 2 : 0;
    };
    syncVolume(host.volume());
    const unwatchVolume = host.watchVolume(syncVolume);
    const unwatchControls = host.watchControls(() => syncVolume(host.volume()));
    return () => {
      unwatchControls();
      unwatchVolume();
    };
  }, [host]);

  useEffect(() => {
    const element = ref.current;
    if (!playing || !element) return;
    let active = true;
    void Promise.resolve(beforePlay()).then(() => {
      if (active && !host.playing()) return element.play();
    }).catch(() => {});
    return () => {
      active = false;
      element.pause();
    };
  }, [playing, host, beforePlay]);

  return <audio ref={ref} src={url} loop preload={playing ? "auto" : "none"} />;
}
