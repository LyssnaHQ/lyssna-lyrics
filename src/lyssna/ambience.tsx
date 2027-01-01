import { ignoreFailure } from "../ignore-failure";
import { useCommittedRef } from "../component-refs";
import { preventDefault } from "../listen";
import { watchAmbience } from "./ambience-clock";
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import type Kawarp from "../../vendor/kawarp-core-1.4.0";
import { preparedBackground } from "./artwork-color";
import { drawLocalArtwork, isLocalArtwork } from "./local-artwork";

export const Ambience = memo(function Ambience({
  image,
  reduceMotion = false,
  animate = false,
  brightness = 100,
  findVideo,
}: {
  /** Artwork URL used instead of the track's album art. */
  image?: string;
  reduceMotion?: boolean;
  animate?: boolean;
  /** Percentage of the default lighting. */
  brightness?: number;
  /** Follow the caller's current video, including replacements between renders. */
  findVideo?: () => HTMLVideoElement | null | undefined;
}) {
  const source = image ?? "",
    surface = useRef<HTMLCanvasElement>(null),
    clock = useRef<ReturnType<typeof watchAmbience> | null>(null),
    following = useRef<HTMLVideoElement | null>(null),
    artwork = useCommittedRef(source),
    restoreCover = useRef<() => void>(undefined),
    lookup = useCommittedRef(findVideo),
    motion = useRef(false);
  const followVideo = !!findVideo;
  motion.current = animate && !reduceMotion;
  // A GPU reset, as a game can cause, loses the canvas's WebGL context and
  // leaves a flat colour. Each loss swaps in a fresh canvas and renderer.
  const [generation, setGeneration] = useState(0);
  const [loadedLocalCover, setLoadedLocalCover] = useState<{ source: string; generation: number }>();

  async function loadCover(engine: Kawarp, url: string, page: Document, current: () => boolean) {
    const local = isLocalArtwork(url);
    const canvas = local ? (await drawLocalArtwork(url, page, 512))?.canvas : await preparedBackground(url);
    if (!current()) return;
    if (!canvas) return local ? undefined : engine.loadImage(url);
    const ready = engine.pendingShaders;
    if (ready) {
      await ready;
      if (!current()) return;
    }
    // WebGL accepts the scaled canvas directly. No PNG encode/decode pass.
    engine.loadImageElement(canvas);
    if (local && current()) setLoadedLocalCover({ source: url, generation });
    return true;
  }
  useEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    // The GPU may still be recovering when we create the context or
    // when the first image needs the linked shaders.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const replaceCanvas = () => setGeneration((value) => value + 1);
    const retry = () => { timer = setTimeout(replaceCanvas, 2000); };
    const cancelRetry = () => clearTimeout(timer);
    let watching: ReturnType<typeof watchAmbience>;
    try {
      watching = watchAmbience(canvas, motion, following, retry);
    } catch {
      retry();
      return cancelRetry;
    }
    clock.current = watching;
    const lost = (event: Event) => {
      preventDefault(event);
      replaceCanvas();
    };
    canvas.addEventListener("webglcontextlost", lost);
    return () => {
      cancelRetry();
      canvas.removeEventListener("webglcontextlost", lost);
      watching.stop();
      clock.current = null;
      following.current = null;
      // A removed background won't reuse the drawing buffer. Leave a still
      // mounted canvas alone if React is restarting its effects.
      if (!canvas.isConnected) {
        const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
        if (gl && !gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }, [generation]);
  useEffect(() => {
    const canvas = surface.current;
    const watching = clock.current;
    if (!followVideo || !canvas || !watching) return;
    const { engine } = watching;
    const failed = new WeakMap<HTMLVideoElement, string>();
    let followingSource = "";
    const stopFollowing = () => {
      if (!following.current || clock.current !== watching) return;
      following.current = null;
      delete surface.current?.dataset.source;
      engine.unloadVideo();
      restoreCover.current?.();
    };
    let waiting = false;
    const look = (linked = false): boolean | void => {
      if (waiting) return;
      const video = lookup.current?.();
      if (!video || video.error || video.readyState === video.HAVE_NOTHING) return stopFollowing();
      // Spotify can reuse the same element for a different song. The old
      // sample history and any upload failure belong to the previous URL.
      const url = video.currentSrc || video.src;
      if (failed.get(video) === url) return stopFollowing();
      if (!linked && video === following.current && followingSource === url) return;
      if (video.seeking || video.readyState < video.HAVE_CURRENT_DATA) return stopFollowing();
      if (video === following.current && followingSource !== url) engine.unloadVideo();
      following.current = video;
      followingSource = url;
      const ready = !linked && engine.pendingShaders;
      if (ready) {
        // Reserve the video so the cover effect can skip its fetch. Look
        // again when the GPU is ready in case playback changed meanwhile.
        waiting = true;
        void ready.then(() => {
          if (!waiting) return;
          waiting = false;
          if (look(true)) watching.restart();
        });
        return;
      }
      const motion = video.hasAttribute("data-motion-cover");
      const onError = () => {
        if (following.current !== video || followingSource !== url) return;
        failed.set(video, url);
        stopFollowing();
      };
      try {
        engine.loadVideo(video, {
          // Keep the source's shape in the colour map.
          sampleWidth: motion ? 96 : 72,
          sampleHeight: motion ? 96 : 128,
          onError,
        });
      } catch {
        onError();
        return;
      }
      if (following.current !== video) return;
      if (surface.current) surface.current.dataset.source = motion ? "motion" : "canvas";
      return true;
    };
    watching.follow(look);
    return () => {
      waiting = false;
      watching.follow();
      stopFollowing();
    };
  }, [followVideo, generation, lookup]);
  // A new panel provides a new lookup, but can still contain the same
  // decoder. Recheck its identity before discarding the sample history.
  useEffect(() => {
    if (findVideo) clock.current?.checkVideo();
  }, [findVideo, generation]);
  useEffect(() => {
    const watching = clock.current;
    const canvas = surface.current;
    if (!source || !canvas || !watching) return;
    const { engine } = watching;
    const current = (): boolean => restoreCover.current === show && artwork.current === source && !following.current;
    const show = () => {
      // A song change can stop the old video before this effect switches
      // covers. Leave the new request to the owner of the new source.
      if (!current()) return;
      void loadCover(engine, source, canvas.ownerDocument, current)
        .then(loaded => { if (loaded && current()) watching.restart(); })
        .catch(ignoreFailure);
    };
    restoreCover.current = show;
    show();
    return () => {
      restoreCover.current = undefined;
      engine.cancelImage();
    };
  }, [source, generation, artwork]);
  useEffect(() => clock.current?.restart(), [animate, reduceMotion]);
  return (
    <div
      className={`ambience ${reduceMotion ? "still" : ""}`}
      style={{ "--ambience-brightness": brightness / 100 } as CSSProperties}
      aria-hidden="true"
    >
      <canvas key={generation} ref={surface} className="ambient-layer" />
      {isLocalArtwork(source) && (loadedLocalCover?.source !== source || loadedLocalCover.generation !== generation) &&
        <img className="ambient-local-cover" src={source} alt="" />}
      <div className="ambient-shade" />
    </div>
  );
});
