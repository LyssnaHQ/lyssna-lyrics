import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Music2 } from "lucide-react";
import type { CanvasInfo, Host } from "./host";
import type { ReadyMotionCover } from "./motion-artwork";
import { LyricsVisualiser } from "./lyssna/lyrics-visualiser";
import { spectrumBars, VISUALISER_BARS, type VisualiserFrame } from "./lyssna/visualiser-frame";
import { playCanvasMedia } from "./canvas-media";
import { IS_MAC } from "./creator/environment";
import { recordedAudioSaved, type SpotifyCapture } from "./creator/spotify-capture";
import { recordedTileBounds, savedAudioCleared, type RecordingUpdate } from "./creator/captured-replay";
import { readRecordedSpectrumTile } from "./creator/recorded-spectrum";
import { AMPLITUDE_COLUMN, LIVE_TILE_MS, liveSpectrumCleared, readLiveTiles, type LiveTile } from "./creator/spectrum-storage";
import { spotifySongUri } from "./spotify-song";
import { cappedFps } from "./lyssna/frame-cap";
import { estimateBars, lyricAccents } from "./visualiser-estimate";
import type { Lyrics } from "./lyssna/types";
import { preceding } from "./playback";

export function placeholderArtwork(page: Document = document) {
  const canvas = page.createElement("canvas");
  canvas.width = canvas.height = 96;
  const context = canvas.getContext("2d");
  if (!context) return;
  const hue = Math.floor(Math.random() * 360);
  const accent = (hue + 35 + Math.floor(Math.random() * 100)) % 360;
  context.fillStyle = `hsl(${hue} 31% 13%)`;
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (const { x, y, radius, color } of [
    { x: 21, y: 15, radius: 80, color: `${hue} 52% 37%` },
    { x: 84, y: 84, radius: 71, color: `${accent} 48% 32%` },
  ]) {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `hsl(${color})`);
    gradient.addColorStop(1, `hsl(${color} / 0)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas.toDataURL();
}

export function TrackArtwork({ src, alternate, className = "cover", placeholder, loading, onUnavailable }: {
  src?: string; alternate?: string; className?: string; placeholder?: string; loading?: "lazy" | "eager"; onUnavailable?(): void;
}) {
  const [failure, setFailure] = useState<{ src?: string; alternate?: string; urls: string[] }>();
  const failed = failure?.src === src && failure?.alternate === alternate ? failure?.urls : undefined;
  const cover = [src, alternate].find(url => url && !failed?.includes(url));
  const fallback = useMemo(() => cover ? undefined : placeholder ?? placeholderArtwork(), [cover, placeholder]);
  if (cover) return <img className={className} src={cover} alt="" loading={loading} onError={() => {
    setFailure({ src, alternate, urls: [...(failed ?? []), cover] });
    if (!alternate || alternate === cover || failed?.includes(alternate)) onUnavailable?.();
  }} />;
  return <div className={`${className} lyssna-cover-placeholder`} role="img" aria-label="No cover artwork"
    style={fallback ? { backgroundImage: `url("${fallback}")` } : undefined}>
    <Music2 aria-hidden="true" />
  </div>;
}

export function useCanvas(host: Host, trackId: string | undefined, enabled: boolean) {
  const [canvas, setCanvas] = useState<{ trackId: string; info: CanvasInfo }>();
  useEffect(() => {
    if (!enabled || !trackId) return;
    let active = true;
    let timer: number | undefined;
    async function lookup(retry: boolean) {
      const info = await host.trackCanvas(trackId!);
      if (!active) return;
      if (info && (!info.type || /^VIDEO(?:_|$)/i.test(info.type)) && (info.fileId || canvasUrl(info.url))) {
        setCanvas({ trackId: trackId!, info });
      } else if (info === undefined && retry) {
        timer = window.setTimeout(() => void lookup(false), 1_500);
      } else {
        setCanvas((old) => old?.trackId === trackId ? undefined : old);
      }
    }
    void lookup(true);
    return () => { active = false; window.clearTimeout(timer); };
  }, [host, trackId, enabled]);
  return enabled && canvas?.trackId === trackId ? canvas?.info : undefined;
}

function canvasUrl(value?: string) {
  try {
    const url = new URL(value ?? "");
    if (url.protocol === "https:" && /\.(?:scdn\.co|spotifycdn\.(?:com|net))$/i.test(url.hostname)) return url.href;
  } catch { /* Keep the cover when Spotify has no usable Canvas URL. */ }
}

export function CanvasArtwork<T extends CanvasInfo | ReadyMotionCover>({ info, cover, playing, onUnavailable, onVideo, heldFrame, preparing }: {
  info: T; cover: string; playing: boolean; onUnavailable(info: T): void;
  onVideo(video: HTMLVideoElement | null): void; heldFrame?: number; preparing?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const frameSelected = useRef(false);
  const apple = "state" in info;
  function syncFrame(video: HTMLVideoElement) {
    if (preparing || video.ownerDocument.hidden) { video.pause(); return; }
    if (heldFrame === undefined && playing) {
      void video.play().catch(() => {});
      return;
    }
    video.pause();
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    if (heldFrame !== undefined) {
      const target = Math.min(heldFrame, Math.max(0, video.duration - 0.001));
      if (!frameSelected.current || Math.abs(video.currentTime - target) > 0.001) video.currentTime = target;
    } else {
      if (frameSelected.current || !video.seekable.length) return;
      const start = video.seekable.start(0);
      const end = video.seekable.end(0);
      if (end <= start) return;
      video.currentTime = start + (end - start) * (0.05 + Math.random() * 0.9);
    }
    frameSelected.current = true;
  }
  const attach = useCallback((video: HTMLVideoElement | null) => {
    ref.current = video;
    onVideo(video);
  }, [onVideo]);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    frameSelected.current = false;
    const controller = new AbortController();
    const direct = "state" in info ? info.url : canvasUrl(info.url);
    const fileId = "state" in info ? undefined : info.fileId;
    let usingDirect = false;
    function useDirect() {
      if (controller.signal.aborted) return;
      if (usingDirect || !direct) {
        onUnavailable(info);
        if ("state" in info) info.retry?.();
        return;
      }
      usingDirect = true;
      frameSelected.current = false;
      video!.src = direct;
    }
    video.addEventListener("error", useDirect);
    if (fileId) void playCanvasMedia(video, fileId, controller.signal).catch(() => { if (!usingDirect) useDirect(); });
    else useDirect();
    return () => {
      video.removeEventListener("error", useDirect);
      video.pause();
      controller.abort();
      // Aborting an attached MediaSource already detaches and resets it.
      if (video.hasAttribute("src")) {
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [info, onUnavailable]);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const sync = () => syncFrame(video);
    sync();
    video.ownerDocument.addEventListener("visibilitychange", sync);
    return () => video.ownerDocument.removeEventListener("visibilitychange", sync);
  }, [playing, heldFrame, preparing, apple]);
  return <div className="lyrics-canvas-cover" data-macos={IS_MAC || undefined}><video ref={attach} data-canvas-video=""
    data-motion-cover={apple ? "" : undefined} crossOrigin={apple ? "anonymous" : undefined}
    poster={cover || undefined} preload="auto" muted autoPlay={playing && heldFrame === undefined} loop playsInline
    onDurationChange={(event) => syncFrame(event.currentTarget)} onLoadedData={(event) => syncFrame(event.currentTarget)}
    onCanPlay={(event) => syncFrame(event.currentTarget)} onPlaying={() => { frameSelected.current = true; }}
    aria-label={apple ? "Apple Music animated artwork" : "Spotify Canvas"} /></div>;
}

export function CanvasBackdrop({ video, cover, brightness, animate }: {
  video: HTMLVideoElement | null; cover?: string; brightness: number; animate: boolean;
}) {
  const surface = useRef<HTMLCanvasElement>(null);
  const light = Math.min(1, (166 / 255) * brightness / 100);
  useEffect(() => {
    const canvas = surface.current;
    if (!video || !canvas) return;
    // This surface only draws video. Let Chromium choose accelerated storage.
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return;
    const page = video.ownerDocument;
    const view = page.defaultView ?? window;
    const frameWidth = 80;
    let callback = 0;
    let lastDraw = -Infinity;
    let backdropFps = IS_MAC ? 15 : 30;
    let drawCost = 0;
    const filter = `blur(5px) saturate(2.5) brightness(${light})`;

    // Sample the video already playing in the foreground at a small size.
    const draw = (now: number) => {
      if (page.hidden || !video.videoWidth || !video.videoHeight || video.readyState < video.HAVE_CURRENT_DATA) return;
      const { width, height } = canvas;
      const scale = 1.3 * Math.max(width / video.videoWidth, height / video.videoHeight);
      const drawnWidth = video.videoWidth * scale;
      const drawnHeight = video.videoHeight * scale;
      if (!IS_MAC) context.filter = filter;
      const primed = canvas.hasAttribute("data-painted");
      // Keep the original 30 fps blend time as the sampling rate changes.
      const blendFrames = IS_MAC ? Math.max(1, (now - lastDraw) * 30 / 1000) : 1;
      context.globalAlpha = primed ? 1 - 0.7 ** blendFrames : 1;
      const start = IS_MAC ? view.performance.now() : 0;
      context.drawImage(video, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
      if (IS_MAC && primed) {
        // Smooth out isolated stalls and require headroom before speeding up.
        drawCost += (view.performance.now() - start - drawCost) / 8;
        if (drawCost > 8) backdropFps = 5;
        else if (drawCost < 2) backdropFps = 15;
        else if ((backdropFps === 15 && drawCost > 4) || (backdropFps === 5 && drawCost < 5)) backdropFps = 10;
      }
      if (!primed) canvas.dataset.painted = "";
      lastDraw = now;
    };
    const stop = () => {
      if (callback) video.cancelVideoFrameCallback(callback);
      callback = 0;
    };
    const schedule = () => {
      if (!animate || page.hidden || video.paused || video.ended) return;
      callback = video.requestVideoFrameCallback((now) => {
        callback = 0;
        if (now - lastDraw >= 1000 / cappedFps(backdropFps) - 1) draw(now);
        schedule();
      });
    };
    const refresh = () => {
      stop();
      draw(view.performance.now());
      schedule();
    };
    const resize = ([{ contentRect }]: ResizeObserverEntry[]) => {
      const height = Math.max(1, Math.round(frameWidth * contentRect.height / Math.max(1, contentRect.width)));
      if (canvas.width !== frameWidth || canvas.height !== height) {
        canvas.width = frameWidth;
        canvas.height = height;
        delete canvas.dataset.painted;
        refresh();
      }
    };
    const reset = () => {
      stop();
      delete canvas.dataset.painted;
    };
    const observer = new ResizeObserver(resize);
    const videoEvents = ["loadeddata", "playing", "pause", "seeked"];
    observer.observe(canvas);
    for (const event of videoEvents) video.addEventListener(event, refresh);
    video.addEventListener("emptied", reset);
    page.addEventListener("visibilitychange", refresh);
    return () => {
      reset();
      observer.disconnect();
      for (const event of videoEvents) video.removeEventListener(event, refresh);
      video.removeEventListener("emptied", reset);
      page.removeEventListener("visibilitychange", refresh);
      canvas.width = canvas.height = 0;
    };
  }, [animate, light, video]);

  return <div className="lyrics-canvas-backdrop" aria-hidden="true"
    style={{ "--canvas-backdrop-brightness": light } as CSSProperties}>
    {cover && <img src={cover} alt="" />}
    <canvas ref={surface} data-css-blur={IS_MAC || undefined} />
  </div>;
}

export function SpotifyVisualiser({ host, trackId, playing, opacity, capture, motion, lyrics, read }: {
  host: Host; trackId: string; playing: boolean; opacity: number; capture: SpotifyCapture;
  motion: RefObject<VisualiserFrame | null>; lyrics?: Lyrics; read?: () => number;
}) {
  const [analysis, setAnalysis] = useState<Awaited<ReturnType<Host["analysis"]>>>();
  const cues = useMemo(() => lyricAccents(lyrics), [lyrics]);
  const recording = useRef<Promise<boolean> | undefined>(undefined);
  const saved = useRef<{ index: number; tile?: LiveTile }>(undefined);
  useEffect(() => {
    let active = true;
    void host.analysis(trackId)?.then((result) => { if (active) setAnalysis(result); }).catch(() => {});
    return () => { active = false; };
  }, [host, trackId]);
  useEffect(() => {
    const clear = (event: Event) => {
      const uri = (event as CustomEvent<string | undefined>).detail;
      if (!uri || uri === spotifySongUri(trackId)) {
        recording.current = undefined;
        saved.current = undefined;
      }
    };
    const savedAudio = (event: Event) => {
      const update = (event as CustomEvent<RecordingUpdate>).detail;
      if (update.uri !== spotifySongUri(trackId)) return;
      recording.current = Promise.resolve(true);
      if (!saved.current) return;
      if (!update.seconds || update.seconds.some((second) => Math.floor(second * 1000 / LIVE_TILE_MS) === saved.current?.index)) {
        saved.current = undefined;
      }
    };
    window.addEventListener(liveSpectrumCleared, clear);
    window.addEventListener(savedAudioCleared, clear);
    window.addEventListener(recordedAudioSaved, savedAudio);
    return () => {
      saved.current = undefined;
      recording.current = undefined;
      window.removeEventListener(liveSpectrumCleared, clear);
      window.removeEventListener(savedAudioCleared, clear);
      window.removeEventListener(recordedAudioSaved, savedAudio);
    };
  }, [trackId]);

  const spectrum = useMemo(() => {
    const bars = new Uint8Array(VISUALISER_BARS);
    return () => {
      const position = read?.() ?? host.position();
      if (!Number.isFinite(position) || position < 0) return;
      const captured = capture.spectrum(trackId);
      if (captured) return captured;
      const time = position / 1000;
      const segment = analysis?.segments?.length ? preceding(analysis.segments, time) : undefined;
      if (!segment?.pitches?.length) {
        const index = Math.floor(position / LIVE_TILE_MS);
        if (saved.current?.index !== index) {
          const request = { index, tile: undefined as LiveTile | undefined };
          saved.current = request;
          const uri = spotifySongUri(trackId);
          // Avoid keeping a decoder worker alive with empty five-second tiles.
          recording.current ??= recordedTileBounds(uri).then(Boolean, () => true);
          void recording.current.then(async available => {
            if (saved.current !== request) return;
            if (available) request.tile = await readRecordedSpectrumTile(uri, index, undefined, 100, 128).catch(() => undefined);
            if (!request.tile && saved.current === request) request.tile = (await readLiveTiles(uri, index, index))[0];
          }).catch(() => {});
        }
        const tile = saved.current.tile;
        if (tile) {
          const columns = tile.filled.length;
          const column = Math.floor((position % LIVE_TILE_MS) * columns / LIVE_TILE_MS);
          const format = tile.filled[column];
          if (format) return spectrumBars(bars, tile.levels, columns, column, !!(format & AMPLITUDE_COLUMN));
        }
      }
      return estimateBars(bars, analysis, segment, time, preceding(cues, time)?.start);
    };
  }, [host, trackId, analysis, capture, read, cues]);

  return <LyricsVisualiser playing={playing} opacity={opacity} spectrum={spectrum} motion={motion} />;
}
