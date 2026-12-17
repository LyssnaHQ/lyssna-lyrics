import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import Kawarp from "@kawarp/core";
import { drawLocalArtwork, isLocalArtwork } from "./local-artwork";
import {
  ambienceFps,
  ambienceSize,
  onWindowActivity,
  windowActivity as openerActivity,
} from "./window-activity";
export const Ambience = memo(function Ambience({
  image,
  reduceMotion = false,
  animate = false,
  warp = 1,
  speed = 1,
  shade = true,
  brightness = 100,
  saturation = 3,
  followCanvas = false,
  followMotion = false,
}: {
  /** Artwork URL used instead of the track's album art. */
  image?: string;
  reduceMotion?: boolean;
  animate?: boolean;
  /** Kawarp warp intensity; 1 matches the lyrics page. */
  warp?: number;
  /** Kawarp animation speed; 1 matches the lyrics page. */
  speed?: number;
  /** Omit when the parent applies this same gradient with its other shading. */
  shade?: boolean;
  /** Percentage of the default lighting. */
  brightness?: number;
  /** Kawarp colour boost. 3, its maximum, stands in for Spicy Lyrics'
   * `saturate(2.5)` filter on top of 1.5 without a full-panel filter pass. */
  saturation?: number;
  /** Warp the panel's playing Canvas video instead of the artwork, as Spicy
   * Lyrics' Now Playing background does; "window" follows whichever Canvas
   * the window shows, the lyrics page's first. A function selects a native
   * Canvas outside this ambience layer. */
  followCanvas?: boolean | "window" | (() => HTMLVideoElement | undefined);
  followMotion?: boolean;
}) {
  const source = image ?? "",
    surface = useRef<HTMLCanvasElement>(null),
    renderer = useRef<Kawarp | null>(null),
    resume = useRef<((settleMs?: number) => void) | null>(null),
    following = useRef<HTMLVideoElement | null>(null),
    artwork = useRef(source),
    motion = useRef({ animate, reduceMotion });
  motion.current = { animate, reduceMotion };
  // A GPU reset, as a game can cause, loses the canvas's WebGL context and
  // leaves a flat colour. Each loss swaps in a fresh canvas and renderer.
  const [generation, setGeneration] = useState(0);
  const [loadedLocalCover, setLoadedLocalCover] = useState<{ source: string; generation: number }>();
  artwork.current = source;

  async function loadCover(engine: Kawarp, url: string, page: Document, current: () => boolean) {
    if (!isLocalArtwork(url)) return engine.loadImage(url);
    const drawn = await drawLocalArtwork(url, page, 512);
    if (!drawn || !current()) return;
    const blob = await new Promise<Blob | null>(resolve => drawn.canvas.toBlob(resolve, "image/png"));
    if (!blob || !current()) return;
    await engine.loadBlob(blob);
    if (current()) setLoadedLocalCover({ source: url, generation });
  }
  useEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    const page = canvas.ownerDocument;
    const view = page.defaultView ?? window;
    const windowActivity = view === window ? openerActivity : () => ({ minimized: page.hidden, focused: page.hasFocus() });
    let engine: Kawarp;
    try {
      engine = new Kawarp(canvas, {
        warpIntensity: 1,
        blurPasses: 8,
        animationSpeed: 1,
        saturation,
        dithering: 0.008,
        transitionDuration: 500,
        tintIntensity: 0,
        scale: 1,
        highPrecisionOutput: true,
      });
    } catch {
      // The GPU may still be coming back; try again shortly.
      const retry = setTimeout(() => setGeneration((value) => value + 1), 2000);
      return () => clearTimeout(retry);
    }
    renderer.current = engine;
    const lost = (event: Event) => {
      event.preventDefault();
      setGeneration((value) => value + 1);
    };
    canvas.addEventListener("webglcontextlost", lost);
    let frame = 0,
      nextFrame = 0,
      // Still ambience keeps drawing until this time so artwork crossfades,
      // which run on the wall clock, finish instead of freezing at the start.
      settle = 0,
      visible = true,
      disposed = false;
    const reduced = view.matchMedia("(prefers-reduced-motion: reduce)"),
      allowed = () =>
        !disposed &&
        visible &&
        !page.hidden &&
        ambienceFps(windowActivity()) > 0 &&
        motion.current.animate &&
        !motion.current.reduceMotion &&
        !reduced.matches;
    const settling = () =>
      !disposed &&
      visible &&
      !page.hidden &&
      !windowActivity().minimized &&
      performance.now() < settle;
    const tick = (time: number) => {
      if (!allowed() && !settling()) return;
      if (time >= nextFrame - 1) {
        const interval = 1000 / Math.max(1, ambienceFps(windowActivity()));
        engine.renderFrame();
        // Keep the cadence on high-refresh displays without drawing missed frames.
        nextFrame = (time - nextFrame < interval ? nextFrame : time) + interval;
      }
      frame = view.requestAnimationFrame(tick);
    };
    const restart = () => {
      view.cancelAnimationFrame(frame);
      if (disposed) return;
      nextFrame = 0;
      engine.start();
      engine.stop();
      engine.renderFrame();
      // Kawarp samples video frames only while its own loop runs. Ours paces
      // the drawing, so the engine is marked playing without that loop.
      if (following.current && allowed())
        (engine as unknown as { isPlaying: boolean }).isPlaying = true;
      if (allowed() || settling()) frame = view.requestAnimationFrame(tick);
    };
    resume.current = (settleMs = 0) => {
      settle = Math.max(settle, performance.now() + settleMs);
      restart();
    };
    const resize = () => {
      const box = canvas.getBoundingClientRect(),
        longest = ambienceSize(windowActivity()),
        scale = Math.min(
          1,
          longest / Math.max(1, box.width),
          longest / Math.max(1, box.height),
        ),
        width = Math.max(1, Math.round(box.width * scale)),
        height = Math.max(1, Math.round(box.height * scale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        engine.resize();
      }
      restart();
    };
    const sizes = new ResizeObserver(resize);
    sizes.observe(canvas);
    resize();
    const observer = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? false;
      restart();
    });
    observer.observe(canvas);
    page.addEventListener("visibilitychange", restart);
    // Release canvas space when the Spotify window is hidden.
    const stopActivity = view === window ? onWindowActivity(resize) : undefined;
    if (view !== window) {
      view.addEventListener("focus", resize);
      view.addEventListener("blur", resize);
    }
    reduced.addEventListener("change", restart);
    return () => {
      disposed = true;
      canvas.removeEventListener("webglcontextlost", lost);
      view.cancelAnimationFrame(frame);
      sizes.disconnect();
      observer.disconnect();
      page.removeEventListener("visibilitychange", restart);
      stopActivity?.();
      view.removeEventListener("focus", resize);
      view.removeEventListener("blur", resize);
      reduced.removeEventListener("change", restart);
      resume.current = null;
      renderer.current = null;
      following.current = null;
      engine.dispose();
      // A removed background won't reuse the drawing buffer. Leave a still
      // mounted canvas alone if React is restarting its effects.
      if (!canvas.isConnected) {
        const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
        if (gl && !gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }, [generation]);
  useEffect(() => {
    if (!followCanvas && !followMotion) return;
    const engine = renderer.current;
    if (!engine) return;
    const failed = new WeakSet<HTMLVideoElement>();
    const stopFollowing = () => {
      if (!following.current || renderer.current !== engine) return;
      following.current = null;
      delete surface.current?.dataset.source;
      engine.unloadVideo();
      const cover = artwork.current;
      if (cover && panel)
        void loadCover(engine, cover, panel.ownerDocument, () =>
          renderer.current === engine && artwork.current === cover && !following.current)
          .then(() => resume.current?.(engine.transitionDuration + 100))
          .catch(() => {});
    };
    // The panel's own Canvas comes and goes with songs; look for it twice a
    // second rather than threading the element through every parent. Only
    // this ambience's panel is searched, so the lyrics page's Canvas never
    // tints Now Playing.
    const panel = surface.current?.parentElement?.parentElement;
    const root = panel?.getRootNode() as Document | ShadowRoot | undefined;
    const look = () => {
      const canvasVideo = typeof followCanvas === "function"
        ? followCanvas()
        : followCanvas === "window"
          ? (root?.querySelector<HTMLVideoElement>(
              ".lyrics-page video[data-canvas-video]",
            ) ??
            panel?.ownerDocument.querySelector<HTMLVideoElement>(
              ".now-playing video[data-canvas-video]",
            ))
          : followCanvas ? panel?.querySelector<HTMLVideoElement>("video[data-canvas-video]") : undefined;
      const motionVideo = followMotion ? panel?.querySelector<HTMLVideoElement>("video[data-motion-cover]") : undefined;
      const video = [canvasVideo, motionVideo].find(candidate => candidate && !failed.has(candidate) &&
        (candidate === following.current || (!candidate.seeking && candidate.readyState >= candidate.HAVE_CURRENT_DATA)));
      if (!video) return stopFollowing();
      if (video === following.current) return;
      following.current = video;
      const motion = video.hasAttribute("data-motion-cover");
      try {
        engine.loadVideo(video, {
          // Keep the source's shape in the colour map.
          sampleWidth: motion ? 96 : 72,
          sampleHeight: motion ? 96 : 128,
          // Sample colors independently of foreground playback and the
          // 60 Hz warp. Kawarp smooths between video texture uploads.
          frameRate: 15,
          // Fast cuts ease in instead of flashing across the panel.
          smoothing: 100,
          onError: () => {
            failed.add(video);
            stopFollowing();
          },
        });
      } catch {
        failed.add(video);
        stopFollowing();
        return;
      }
      if (following.current !== video) return;
      if (surface.current) surface.current.dataset.source = motion ? "motion" : "canvas";
      resume.current?.();
    };
    look();
    const timer = setInterval(look, 500);
    return () => {
      clearInterval(timer);
      stopFollowing();
    };
  }, [followCanvas, followMotion, generation]);
  useEffect(() => {
    if (!source || following.current || !surface.current || !renderer.current) return;
    let cancelled = false;
    const engine = renderer.current;
    void loadCover(engine, source, surface.current.ownerDocument, () =>
      !cancelled && renderer.current === engine && artwork.current === source && !following.current)
      .then(() => {
        if (!cancelled) resume.current?.(engine.transitionDuration + 100);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [source, generation]);
  useEffect(() => resume.current?.(), [animate, reduceMotion]);
  useEffect(() => {
    renderer.current?.setOptions({
      warpIntensity: warp,
      animationSpeed: speed,
      saturation,
    });
  }, [warp, speed, saturation, generation]);
  return (
    <div
      className={`ambience ${reduceMotion ? "still" : ""}`}
      style={{ "--ambience-brightness": brightness / 100 } as CSSProperties}
      aria-hidden="true"
    >
      <canvas
        key={generation}
        width={512}
        height={288}
        ref={surface}
        className="ambient-layer"
      />
      {isLocalArtwork(source) && (loadedLocalCover?.source !== source || loadedLocalCover.generation !== generation) &&
        <img className="ambient-local-cover" src={source} alt="" />}
      {shade && <div className="ambient-shade" />}
    </div>
  );
});
