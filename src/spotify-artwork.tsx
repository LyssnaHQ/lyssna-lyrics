import { ignoreFailure } from "./ignore-failure";
import { useCommittedRef } from "./component-refs";
import { onVisibilityChange } from "./listen";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Music2 } from "lucide-react";
import type { CanvasInfo, Host } from "./host";
import type { ReadyMotionCover } from "./motion-artwork";
import { LyricsVisualiser } from "./lyssna/lyrics-visualiser";
import { VISUALISER_BARS, type VisualiserFrame } from "./lyssna/visualiser-frame";
import { canStreamCanvas, playCanvasMedia } from "./canvas-media";
import type { SpotifyCapture } from "./creator/spotify-capture";
import { useSavedSpectrum } from "./creator/use-saved-spectrum";
import { estimateBars, lyricAccents } from "./visualiser-estimate";
import type { Lyrics } from "./lyssna/types";
import { preceding, upperBound } from "./timeline";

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

function videoCanvas(info: CanvasInfo) {
  return !info.type || /^VIDEO(?:_|$)/i.test(info.type);
}

function usableCanvas(info?: CanvasInfo | null) {
  if (!info) return;
  if (!videoCanvas(info)) return null;
  if (canStreamCanvas(info.fileId) || canvasUrl(info.url)) return info;
}

export function useCanvas(host: Host, trackId: string | undefined, enabled: boolean, promoted?: CanvasInfo) {
  const uri = enabled && trackId && !trackId.startsWith("spotify:local:") ? `spotify:track:${trackId}` : undefined;
  const [canvas, setCanvas] = useState<{ uri: string; info: CanvasInfo }>();
  const current = canvas?.uri === uri ? canvas?.info : undefined;
  // Select a known video on the first render, before mounting a fallback
  // background or starting an animated album lookup. Network work stays below.
  const ready = useMemo(() => {
    if (uri) return promoted ?? current ?? usableCanvas(host.canvasMetadata(uri));
  }, [host, uri, promoted, current]);
  useEffect(() => {
    // Promotion lasts one render. Pin that exact source before the queue
    // advances, but don't mirror an immediate metadata hit back into state.
    if (uri && promoted && promoted !== current) setCanvas({ uri, info: promoted });
    else if (!current) setCanvas(undefined);
    if (!uri || ready !== undefined) return;
    let active = true;
    let timer: number | undefined;
    const accept = (candidate?: CanvasInfo | null) => {
      const info = usableCanvas(candidate);
      if (!info) return;
      active = false;
      setCanvas({ uri, info });
    };
    // The player can fill in the same queue item after an empty response.
    // Only watch unresolved playback items. Never replace a working decoder.
    const unwatch = host.trackId() === trackId || host.upcomingUri() === uri
      ? host.watchControls(() => { if (active) accept(host.canvasMetadata(uri)); })
      : undefined;
    if (unwatch && active) accept(host.canvasMetadata(uri));
    const lookup = async (retry: boolean) => {
      if (!active) return;
      const info = await host.queryCanvas(uri);
      if (!active) return;
      if (info === undefined && retry) timer = window.setTimeout(() => void lookup(false), 1_500);
      else accept(info);
    };
    void lookup(true);
    return () => { active = false; window.clearTimeout(timer); unwatch?.(); };
  }, [host, trackId, uri, ready, current, promoted]);
  return ready ?? undefined;
}

function canvasUrl(value?: string) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password &&
        /\.(?:scdn\.co|spotifycdn\.(?:com|net))$/i.test(url.hostname)) return url.href;
  } catch { /* Keep the cover when Spotify has no usable Canvas URL. */ }
}

export function CanvasArtwork<T extends CanvasInfo | ReadyMotionCover>({ info, cover, playing, onUnavailable, onVideo, heldFrame, preparing }: {
  info: T; cover: string; playing: boolean; onUnavailable(info: T): void;
  onVideo?(video: HTMLVideoElement | null): void; heldFrame?: number; preparing?: "queue" | "wrapped";
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const frameSelected = useRef(false);
  const unavailable = useCommittedRef(onUnavailable);
  const queued = preparing === "queue";
  const priority = useCommittedRef<RequestPriority>(queued ? "low" : "auto");
  const apple = "state" in info;
  function syncPoster(video: HTMLVideoElement) {
    // A promoted video can already display its first frame. Only assign
    // a poster to a cold load, including a switch to the direct fallback.
    const poster = video.readyState < video.HAVE_CURRENT_DATA ? cover : "";
    if (!poster) video.removeAttribute("poster");
    else if (video.getAttribute("poster") !== poster) video.poster = poster;
  }
  useLayoutEffect(() => {
    if (ref.current) syncPoster(ref.current);
  }, [cover]);
  function syncFrame(video: HTMLVideoElement) {
    if (preparing || video.ownerDocument.hidden) {
      if (!video.paused || video.autoplay) video.pause();
      return;
    }
    if (heldFrame === undefined && playing) {
      if (video.paused || video.ended) void video.play().catch(ignoreFailure);
      return;
    }
    if (!video.paused) video.pause();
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
    onVideo?.(video);
  }, [onVideo]);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    frameSelected.current = false;
    const controller = new AbortController();
    const direct = "state" in info ? info.url : canvasUrl(info.url);
    const fileId = "state" in info ? undefined : info.fileId;
    let active = true;
    let retry = info.retry;
    function fail() {
      if (!active) return;
      active = false;
      unavailable.current(info);
      retry?.();
    }
    function playDirect(url: string) {
      video!.addEventListener("error", fail, { once: true });
      frameSelected.current = false;
      video!.src = url;
    }
    function useDirect() {
      // A decoder error can arrive while later segments are still loading.
      // Stop those requests before assigning the direct fallback.
      video!.removeEventListener("error", useDirect);
      controller.abort();
      if (direct) return playDirect(direct);
      // A player item may only identify the stream. Ask for a direct URL
      // once, only after that stream fails, and keep the same video node.
      const fallback = "state" in info ? undefined : info.fallback?.();
      if (!fallback) return fail();
      void fallback.then(next => {
        if (!active) return;
        const url = next && videoCanvas(next) && canvasUrl(next.url);
        if (!url) return fail();
        retry = next.retry;
        playDirect(url);
      }, fail);
    }
    if (fileId) {
      video.addEventListener("error", useDirect);
      // A queued source can become visible between chunks. Change priority
      // for subsequent requests without restarting the decoder.
      void playCanvasMedia(video, fileId, controller.signal, () => priority.current).catch(() => {
        if (!controller.signal.aborted) useDirect();
      });
    } else if (direct) playDirect(direct);
    else fail();
    return () => {
      active = false;
      video.removeEventListener("error", useDirect);
      video.removeEventListener("error", fail);
      video.pause();
      controller.abort();
      // Aborting an attached MediaSource already detaches and resets it.
      if (video.hasAttribute("src")) {
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [info, unavailable, priority]);
  useLayoutEffect(() => {
    const video = ref.current;
    if (!video) return;
    const sync = () => syncFrame(video);
    // Resume a promoted decoder before its first visible paint. Cold
    // sources synchronize via their media events once a frame is available.
    if (video.hasAttribute("src")) sync();
    if (!preparing) return onVisibilityChange(sync, video.ownerDocument);
  }, [playing, heldFrame, preparing, apple]);
  return <div className={queued ? "lyrics-canvas-preload" : "lyrics-canvas-cover"} aria-hidden={queued || undefined}>
    <video ref={attach} data-canvas-video={queued ? undefined : ""}
    data-motion-cover={apple ? "" : undefined} crossOrigin={apple ? "anonymous" : undefined}
    preload="auto" muted autoPlay={!preparing && playing && heldFrame === undefined} loop playsInline
    onLoadStart={(event) => syncPoster(event.currentTarget)}
    onDurationChange={(event) => syncFrame(event.currentTarget)} onLoadedData={(event) => syncFrame(event.currentTarget)}
    onCanPlay={(event) => syncFrame(event.currentTarget)} onPlaying={() => { frameSelected.current = true; }}
    aria-label={apple ? "Apple Music animated artwork" : "Spotify Canvas"} /></div>;
}

export { CanvasBackdrop } from "./canvas-backdrop";

export function SpotifyVisualiser({ host, trackId, playing, opacity, capture, motion, lyrics, read }: {
  host: Host; trackId: string; playing: boolean; opacity: number; capture: SpotifyCapture;
  motion: RefObject<VisualiserFrame | null>; lyrics?: Lyrics; read?: () => number;
}) {
  const [analysis, setAnalysis] = useState<Awaited<ReturnType<Host["analysis"]>>>();
  const cues = useMemo(() => lyricAccents(lyrics), [lyrics]);
  const savedSpectrum = useSavedSpectrum(trackId);
  useEffect(() => {
    let active = true;
    void host.analysis(trackId)?.then((result) => { if (active) setAnalysis(result); }).catch(ignoreFailure);
    return () => { active = false; };
  }, [host, trackId]);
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
        const saved = savedSpectrum(position);
        if (saved) return saved;
      }
      const next = upperBound(cues, time);
      return estimateBars(bars, analysis, segment, time, next ? cues[next - 1] : undefined);
    };
  }, [host, trackId, analysis, capture, read, cues, savedSpectrum]);

  return <LyricsVisualiser playing={playing} opacity={opacity} spectrum={spectrum} motion={motion} />;
}
