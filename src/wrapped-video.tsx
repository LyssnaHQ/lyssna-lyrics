import { useEffect, useRef, useState } from "react";
import { LoaderCircle, RotateCcw } from "lucide-react";
import type { Host } from "./host";
import type { WrappedVideo as Clip } from "./wrapped-data";
import { loadWrappedVideo } from "./wrapped-video-media";

export function WrappedVideo({ clip, host, backdrop = false, paused = false, onEnd, onReplay }: {
  clip: Clip; host: Host; backdrop?: boolean; paused?: boolean;
  onEnd?: () => void; onReplay?: () => Promise<void> | undefined;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [silent, setSilent] = useState(false);
  const [needsPlay, setNeedsPlay] = useState(false);
  const [finished, setFinished] = useState(false);
  const replaying = useRef(false);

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

  useEffect(() => { if (failed) onEnd?.(); }, [failed, onEnd]);

  async function playMessage() {
    const element = video.current;
    if (!element || replaying.current) return;
    replaying.current = true;
    try {
      if (finished) {
        await onReplay?.();
        if (video.current !== element) return;
        element.currentTime = element.seekable.length ? element.seekable.start(0) : 0;
        if (audio.current?.hasAttribute("src")) audio.current.currentTime = 0;
      }
      await element.play();
    } catch {
      if (video.current === element) setNeedsPlay(true);
    } finally {
      replaying.current = false;
    }
  }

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

  return <div className="wrapped-artist-message" data-finished={finished || undefined}>
    <video ref={video} data-ready={ready && !failed || undefined} aria-label="Artist message"
      playsInline onError={() => setFailed(true)}
      onPlaying={() => { setFinished(false); setNeedsPlay(false); syncVoice(true); }} onTimeUpdate={() => syncVoice()} onVolumeChange={() => syncVoice()}
      onRateChange={() => syncVoice()} onSeeked={() => syncVoice(true)} onSeeking={() => audio.current?.pause()}
      onWaiting={() => audio.current?.pause()} onPause={() => audio.current?.pause()} onEnded={() => {
        audio.current?.pause();
        setFinished(true);
        onEnd?.();
      }} />
    <audio ref={audio} preload="auto" />
    {failed ? <p role="status">Artist video unavailable.</p> : !ready
      ? <p role="status"><LoaderCircle size={18} aria-hidden="true" /> Loading artist video…</p>
      : silent && !finished && <p className="wrapped-artist-audio-status" role="status">Voice audio unavailable for this video.</p>}
    {ready && !failed && (finished || needsPlay) && <button type="button"
      className={`wrapped-artist-start${finished ? " wrapped-artist-replay" : ""}`} onClick={() => { void playMessage(); }}>
      {finished ? <><RotateCcw size={21} aria-hidden="true" /> Replay artist message</> : "Play artist message"}
    </button>}
  </div>;
}
