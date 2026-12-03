import { useEffect, useRef, useState, type RefObject } from "react";
import { LoaderCircle, RotateCcw } from "lucide-react";
import { createSpectrumAnalyser } from "./creator/spectrum-analysis.js";
import type { Host } from "./host";
import type { WrappedVideo as Clip } from "./wrapped-data";
import { loadWrappedVideo } from "./wrapped-video-media";
import type { WrappedAudioLevels } from "./wrapped-ring";

// Scene ambience needs headroom against Spotify's normalized music. At a half-volume
// slider, the quadratic taper and -3 dB trim give about 18% browser gain.
const sceneGain = (level: number) => .7 * level ** 2;

export function WrappedVideo({ clip, host, backdrop = false, sceneAudio = false, muted = false, paused = false, levels, onEnd, onBeforePlay }: {
  clip: Clip; host: Host; backdrop?: boolean; sceneAudio?: boolean; muted?: boolean; paused?: boolean;
  levels?: RefObject<WrappedAudioLevels | undefined>;
  onEnd?: () => void; onBeforePlay?: () => Promise<void> | undefined;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const sceneCanvas = useRef<HTMLCanvasElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [silent, setSilent] = useState(false);
  const [needsPlay, setNeedsPlay] = useState(false);
  const [finished, setFinished] = useState(false);
  const [voiceData, setVoiceData] = useState<Blob>();
  const [software, setSoftware] = useState(false);
  const replaying = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const withVoice = !backdrop || sceneAudio;

  useEffect(() => {
    const element = video.current;
    const voice = audio.current;
    if (!element) return;
    const controller = new AbortController();
    let waveUrl: string | undefined;
    let sliderVolume = 0;
    const syncVolume = (requested: number) => {
      // An unavailable device volume must never leave newly loaded media at full volume.
      sliderVolume = Number.isFinite(requested) && requested >= 0 && requested <= 1 ? requested : 0;
      const volume = backdrop ? sceneGain(sliderVolume) : sliderVolume;
      if (element.volume !== volume) element.volume = volume;
      if (voice && voice.volume !== volume) voice.volume = volume;
    };
    if (withVoice) syncVolume(host.volume());
    const stopVolume = withVoice ? host.watchVolume(syncVolume) : undefined;
    const stopControls = backdrop && withVoice ? host.watchControls(() => {
      const level = host.volume();
      if (level !== sliderVolume) syncVolume(level);
    }) : undefined;
    const canvas = sceneCanvas.current;
    void loadWrappedVideo(element, clip, withVoice, controller.signal, backdrop && canvas ? {
      canvas, paused: () => pausedRef.current,
      onTime: seconds => {
        const length = voice?.duration;
        if (voice && length && Number.isFinite(length) && Math.abs(voice.currentTime - seconds % length) > .18) {
          voice.currentTime = seconds % length;
        }
      },
      onFailure: () => { voice?.pause(); setFailed(true); },
    } : undefined).then(result => {
      if (controller.signal.aborted) return;
      if (withVoice) syncVolume(host.volume());
      if (voice && result.wave) {
        waveUrl = URL.createObjectURL(result.wave);
        voice.volume = element.volume;
        voice.src = waveUrl;
      }
      setSilent(!backdrop && !result.voiceAvailable);
      if (!backdrop) setVoiceData(result.voiceData);
      setSoftware(result.software);
      setReady(true);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      stopVolume?.();
      stopControls?.();
      if (voice && waveUrl) {
        voice.pause();
        voice.removeAttribute("src");
        voice.load();
        URL.revokeObjectURL(waveUrl);
      }
    };
  }, [clip, host, backdrop, withVoice]);

  useEffect(() => {
    const element = video.current;
    if (!levels || !voiceData || !element) return;
    let live = true;
    let read: WrappedAudioLevels | undefined;
    void (async () => {
      const buffer = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(await voiceData.arrayBuffer());
      if (!live) return;
      const left = buffer.getChannelData(0);
      const right = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0);
      let analyse: ReturnType<typeof createSpectrumAnalyser> | undefined;
      read = output => {
        if (element.paused || element.ended || element.muted || element.seeking || !element.volume) return false;
        analyse ??= createSpectrumAnalyser(buffer.sampleRate, output.length);
        analyse(left, right, Math.round(element.currentTime * buffer.sampleRate), output);
        for (let i = 0; i < output.length; i++) {
          const db = 20 * Math.log10(output[i] * element.volume);
          output[i] = Math.max(0, Math.min(1, (db + 76) / 54));
        }
        return true;
      };
      levels.current = read;
    })().catch(() => {});
    return () => { live = false; if (levels.current === read) levels.current = undefined; };
  }, [levels, voiceData]);

  useEffect(() => {
    const element = video.current;
    if (!ready || failed || !element) return;
    if (software) {
      const voice = audio.current;
      if (paused) voice?.pause();
      else if (voice?.hasAttribute("src")) void voice.play().catch(() => {});
      return;
    }
    if (paused) { element.pause(); return; }
    if (element.ended) return;
    let active = true;
    void Promise.resolve(onBeforePlay?.()).then(() => {
      if (active) return element.play();
    }).catch(() => {
      if (active && !backdrop) setNeedsPlay(true);
    });
    return () => { active = false; };
  }, [ready, failed, paused, backdrop, software, onBeforePlay]);

  useEffect(() => { if (failed) onEnd?.(); }, [failed, onEnd]);

  async function playMessage() {
    const element = video.current;
    if (!element || replaying.current) return;
    replaying.current = true;
    try {
      await onBeforePlay?.();
      if (video.current !== element || pausedRef.current) return;
      if (finished) {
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
    if (software) return;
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

  if (backdrop) return <>
    <video className="wrapped-place-video" ref={video} data-ready={ready && !failed && !software || undefined}
      muted={!sceneAudio || muted} loop playsInline preload="auto" onError={() => { if (ready) setFailed(true); }}
      onPlaying={() => syncVoice(true)} onTimeUpdate={() => syncVoice()} onVolumeChange={() => syncVoice()}
      onSeeking={() => audio.current?.pause()} onSeeked={() => syncVoice(true)}
      onWaiting={() => audio.current?.pause()} onPause={() => audio.current?.pause()} />
    <canvas className="wrapped-place-video" ref={sceneCanvas} data-ready={ready && !failed && software || undefined} />
    {sceneAudio && <audio ref={audio} preload="auto" muted={software && muted} loop={software} />}
  </>;

  return <div className="wrapped-artist-message" data-finished={finished || undefined}>
    <video ref={video} data-ready={ready && !failed || undefined} aria-label="Artist message"
      playsInline onError={() => { if (ready) setFailed(true); }}
      onLoadedMetadata={({ currentTarget: element }) => {
        if (element.videoHeight) element.style.setProperty("--artist-aspect", String(element.videoWidth / element.videoHeight));
      }}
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
