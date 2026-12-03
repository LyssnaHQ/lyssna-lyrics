import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { Host } from "./host";
import type { WrappedVideo as Clip } from "./wrapped-data";
import { loadWrappedVideo } from "./wrapped-video-media";

export function WrappedVideo({ clip, host, backdrop = false, paused = false }: {
  clip: Clip; host: Host; backdrop?: boolean; paused?: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [silent, setSilent] = useState(false);
  const [needsPlay, setNeedsPlay] = useState(false);

  useEffect(() => {
    const element = video.current;
    const voice = audio.current;
    if (!element) return;
    const controller = new AbortController();
    let waveUrl: string | undefined;
    const stopVolume = backdrop ? undefined : host.watchVolume(volume => { element.volume = volume; });
    void loadWrappedVideo(element, clip, !backdrop, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (voice && result.wave) {
        waveUrl = URL.createObjectURL(result.wave);
        voice.src = waveUrl;
      }
      setSilent(!backdrop && !result.voiceAvailable);
      setReady(true);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      stopVolume?.();
      if (voice && waveUrl) {
        voice.pause();
        voice.removeAttribute("src");
        voice.load();
        URL.revokeObjectURL(waveUrl);
      }
    };
  }, [clip, host, backdrop]);

  useEffect(() => {
    const element = video.current;
    if (!ready || !element) return;
    if (paused) element.pause();
    else void element.play().catch(() => {
      if (!backdrop && video.current === element) setNeedsPlay(true);
    });
  }, [ready, paused, backdrop]);

  function syncVoice(start = false) {
    const element = video.current;
    const voice = audio.current;
    if (!element || !voice?.hasAttribute("src")) return;
    voice.volume = element.volume;
    voice.muted = element.muted;
    voice.playbackRate = element.playbackRate;
    if (Math.abs(voice.currentTime - element.currentTime) > .12) voice.currentTime = element.currentTime;
    if (start && !element.paused && !element.seeking && voice.paused) {
      void voice.play().then(() => {
        if (element.paused || element.seeking || !voice.hasAttribute("src")) voice.pause();
        else setSilent(false);
      }).catch(() => { if (voice.hasAttribute("src") && !element.paused) setSilent(true); });
    }
  }

  if (backdrop) return <video className="wrapped-place-video" ref={video} data-ready={ready && !failed || undefined}
    muted loop playsInline onError={() => setFailed(true)} />;

  return <div className="wrapped-artist-message">
    <video ref={video} data-ready={ready && !failed || undefined} aria-label="Artist message"
      playsInline onError={() => setFailed(true)}
      onPlaying={() => { setNeedsPlay(false); syncVoice(true); }} onTimeUpdate={() => syncVoice()} onVolumeChange={() => syncVoice()}
      onRateChange={() => syncVoice()} onSeeked={() => syncVoice(true)} onSeeking={() => audio.current?.pause()}
      onWaiting={() => audio.current?.pause()} onPause={() => audio.current?.pause()} onEnded={() => audio.current?.pause()} />
    <audio ref={audio} preload="auto" />
    {failed ? <p role="status">Artist video unavailable.</p> : !ready
      ? <p role="status"><LoaderCircle size={18} aria-hidden="true" /> Loading artist video…</p>
      : silent && <p className="wrapped-artist-audio-status" role="status">Voice audio unavailable for this video.</p>}
    {ready && !failed && needsPlay && <button type="button" className="wrapped-artist-start" onClick={() => {
      void video.current?.play().catch(() => {});
    }}>Play artist message</button>}
  </div>;
}
