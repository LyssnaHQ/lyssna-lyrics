import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Disc3, LoaderCircle, Music, Pause, Play, RotateCw, X } from "lucide-react";
import type { CanvasInfo, Host } from "./host";
import { MotionArtwork, useAlbumMotionArtwork } from "./motion-artwork";
import { usePlayback } from "./playback";
import { readSettings, settingsEvent } from "./settings";
import { CanvasArtwork, useCanvas } from "./spotify-artwork";
import { spotifySongKey, spotifySongUri } from "./spotify-song";
import { storyDuration, wrappedStoryHolds, wrappedStorySong, type Wrapped, type WrappedSong } from "./wrapped-data";
import { countdownPlaces, storyLayout, withPlace } from "./wrapped-layout";
import { loadSpotifyWrapped } from "./wrapped-spotify";
import { createWrappedPlayback, type WrappedPlaybackState } from "./wrapped-playback";
import { LEAD_MS, SaveButton, StoryContent, summaryContext } from "./wrapped-story";
import { WrappedRing } from "./wrapped-ring";
import { preloadWrappedLyrics, type WrappedLyricCache } from "./wrapped-lyrics";
import lyricsStyles from "./lyssna/lyrics.css?inline";
import styles from "./wrapped-view.css?inline";

const HOLD_MS = 220;
const ignoreNavigation = "button, a, [data-playable], .wrapped-now";
const ignoreVideo = () => {};

type RenderCaptions = (playback: WrappedPlaybackState, preloadedLyrics: WrappedLyricCache) => ReactNode;

function WrappedView({ host, renderCaptions, initialLiveRecap, onLiveRecap, close }: {
  host: Host; renderCaptions: RenderCaptions; initialLiveRecap?: Wrapped; onLiveRecap: (recap: Wrapped) => void; close: () => void;
}) {
  const [recap, setRecap] = useState(initialLiveRecap);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [answered, setAnswered] = useState<number | null>(null);
  const [selection, setSelection] = useState<WrappedSong>();
  const [settings, setSettings] = useState(readSettings);
  const [systemReduceMotion, setSystemReduceMotion] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const reduceMotion = settings.reduce_motion || systemReduceMotion;
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [music, setMusic] = useState(true);
  const [playingStory, setPlayingStory] = useState<WrappedPlaybackState>();
  const [unavailableCanvas, setUnavailableCanvas] = useState<CanvasInfo>();
  const hold = useRef<{ timer: number; held: boolean }>(undefined);
  const closeButton = useRef<HTMLButtonElement>(null);
  const playback = useRef<ReturnType<typeof createWrappedPlayback>>(undefined);
  const genreBars = useRef<HTMLSpanElement>(null);
  const stories = useMemo(() => recap?.stories ?? [], [recap]);
  const preloadedLyrics = useMemo<WrappedLyricCache>(() => new Map(), [recap]);
  const places = useMemo(() => countdownPlaces(stories), [stories]);
  const summary = useMemo(() => summaryContext(stories), [stories]);
  const firstSoundtrack = useMemo(() => stories.findIndex(item => !!wrappedStorySong(item)), [stories]);
  const current = stories[index];
  const story = useMemo(() => current && withPlace(current, places.get(current.id)), [current, places]);
  const layout = useMemo(() => story && storyLayout(story), [story]);
  const soundtrack = selection ?? (current && wrappedStorySong(current)) ??
    (index < firstSoundtrack ? wrappedStorySong(stories[firstSoundtrack]) : undefined);
  const waitingForAnswer = !!story?.quiz && answered === null;
  const interactiveResult = !!(layout?.years.length || layout?.cards.length || layout?.picks.length);
  const holds = !!story && (waitingForAnswer || interactiveResult || reduceMotion ||
    wrappedStoryHolds(stories, index));
  const autoplayLabel = holds ? "This recap card advances manually" : paused ? "Resume stories" : "Pause stories";

  const native = usePlayback(host);
  const clip = playingStory && "audio" in playingStory ? playingStory : undefined;
  const nativeUri = native.track?.id ? spotifySongUri(native.track.id) : undefined;
  const playingUri = clip?.song.uri ?? (playingStory && "nativeUri" in playingStory && playingStory.nativeUri === nativeUri
    ? nativeUri : undefined);
  const trackId = spotifySongKey(playingUri);
  const shownSoundtrack = clip?.song ?? (playingUri && playingUri === nativeUri && native.track
    ? { uri: playingUri, title: native.track.title, artists: native.track.artists, image: native.track.cover }
    : soundtrack);
  const activePlaying = clip ? () => !clip.audio.paused : () => !!playingUri && native.playing;
  const readPosition = clip ? () => clip.offsetMs === undefined ? -1 : clip.offsetMs + clip.audio.currentTime * 1000 : host.position;
  const canvasInfo = useCanvas(host, trackId, settings.canvas_lyrics && !reduceMotion);
  const canvas = canvasInfo !== unavailableCanvas ? canvasInfo : undefined;
  const feature = layout?.feature;
  const cover = clip?.song.image ?? (playingUri === nativeUri ? native.track?.cover : undefined) ?? "";
  const featureMatches = !!feature && (feature.uri === playingUri && !!playingUri || sameArtwork(feature.image, cover));
  const animateCover = !!trackId && !!feature && !canvas && settings.animated_covers && !reduceMotion;
  const [album, setAlbum] = useState<{ id: string; uri?: string; upc?: string }>();
  const motion = useAlbumMotionArtwork(
    trackId === native.track?.id ? native.track?.albumUri : album?.id === trackId ? album?.uri : undefined,
    trackId === native.track?.id ? native.track?.albumUpc : album?.id === trackId ? album?.upc : undefined,
    animateCover && featureMatches,
  );

  useEffect(() => {
    if (!animateCover || !featureMatches || !trackId || native.track?.id === trackId) return;
    let live = true;
    void host.lookupTrack(trackId).then(result => {
      if (live && result?.album) setAlbum({ id: trackId, uri: result.album.uri, upc: result.album.external_ids?.upc });
    }).catch(() => {});
    return () => { live = false; };
  }, [host, animateCover, featureMatches, trackId, native.track?.id]);

  useEffect(() => {
    closeButton.current?.focus();
    const player = createWrappedPlayback(host, setPlayingStory);
    playback.current = player;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => setSystemReduceMotion(media.matches);
    const syncSettings = () => setSettings(readSettings());
    media.addEventListener("change", syncMotion);
    window.addEventListener(settingsEvent, syncSettings);
    return () => {
      media.removeEventListener("change", syncMotion);
      window.removeEventListener(settingsEvent, syncSettings);
      window.clearTimeout(hold.current?.timer);
      playback.current = undefined;
      player.dispose();
    };
  }, [host]);

  useEffect(() => {
    if (initialLiveRecap) return;
    const controller = new AbortController();
    void loadSpotifyWrapped(controller.signal).then(wrapped => {
      if (controller.signal.aborted) return;
      onLiveRecap(wrapped);
      setRecap(wrapped);
    }, reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Try again in a moment.");
    });
    return () => controller.abort();
  }, [initialLiveRecap, attempt, onLiveRecap]);

  useEffect(() => {
    if (!music) playback.current?.stop();
    else if (soundtrack) playback.current?.follow(soundtrack);
  }, [host, music, soundtrack, current]);

  useEffect(() => {
    if (!stories.length) return;
    const controller = new AbortController();
    void preloadWrappedLyrics(host, stories, settings, preloadedLyrics, controller.signal);
    return () => controller.abort();
  }, [host, stories, settings, preloadedLyrics]);

  useEffect(() => {
    if (!music || !current) return;
    const player = playback.current;
    const next = stories.slice(index + 1).map(wrappedStorySong)
      .find(song => song?.preview && song.preview !== soundtrack?.preview);
    if (!next) return;
    const timer = window.setTimeout(() => void player?.prepare(next), 500);
    return () => window.clearTimeout(timer);
  }, [music, stories, index, current, soundtrack]);

  function step(delta: number) {
    const next = index + delta;
    if (next < 0 || next >= stories.length) return;
    setAnswered(null);
    setSelection(undefined);
    setIndex(next);
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") close();
    else if (!story) return;
    else if (event.key === "ArrowLeft") step(-1);
    else if (event.key === "ArrowRight") step(1);
    else if (event.key === " " && !holds && !(event.target instanceof HTMLButtonElement)) setPaused(value => !value);
    else if (waitingForAnswer && /^[1-9]$/.test(event.key) && Number(event.key) <= (story.quiz?.choices.length ?? 0)) {
      setAnswered(Number(event.key) - 1);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  function press(event: PointerEvent<HTMLElement>) {
    if (!story || event.button !== 0 || !(event.target instanceof Element) || event.target.closest(ignoreNavigation)) return;
    window.clearTimeout(hold.current?.timer);
    hold.current = { held: false, timer: window.setTimeout(() => {
      if (!hold.current) return;
      hold.current.held = true;
      setHolding(true);
    }, HOLD_MS) };
  }

  function release() {
    window.clearTimeout(hold.current?.timer);
    setHolding(false);
  }

  function cancelPress() {
    release();
    hold.current = undefined;
  }

  function clickStory(event: MouseEvent<HTMLElement>, direction: number) {
    const held = hold.current?.held;
    cancelPress();
    if (!story || !(event.target instanceof Element) || event.target.closest(ignoreNavigation)) return;
    event.preventDefault();
    event.stopPropagation();
    if (direction < 0 || !held) step(direction);
  }

  function canvasArtwork() {
    if (!canvas) return null;
    return <CanvasArtwork info={canvas} cover={cover} playing onUnavailable={setUnavailableCanvas} onVideo={ignoreVideo} />;
  }

  const grain = story?.texture ?? stories.find(item => item.texture)?.texture;
  const storyStyle = {
    "--wrapped-bg": story?.background ?? "#171522",
    "--wrapped-accent": story?.accent ?? "#cded74",
    "--wrapped-grain": grain ? `url(${JSON.stringify(grain)})` : "none",
    "--lead": reduceMotion ? "0ms" : `${LEAD_MS}ms`,
  } as CSSProperties;

  return <section className={`wrapped-view${reduceMotion ? " reduce-motion" : ""}`} aria-label="Your Spotify Wrapped" style={storyStyle} onKeyDown={keys}
    onPointerDown={press} onPointerUp={release} onPointerLeave={cancelPress} onPointerCancel={cancelPress}
    onClick={event => clickStory(event, 1)} onContextMenu={event => clickStory(event, -1)}>
    <div className="wrapped-backdrop" aria-hidden="true">
      {canvas && !featureMatches && <div className="wrapped-canvas">{canvasArtwork()}</div>}
      <span className="wrapped-blob one" /><span className="wrapped-blob two" />
      {story && <WrappedRing host={host} trackId={trackId} clip={clip} readPosition={readPosition} playing={activePlaying} genreBars={genreBars}
        color={story.accent ?? "#cded74"} reduceMotion={reduceMotion} />}
      {story && <span key={`${story.id}:${index}`} className="wrapped-burst" />}
    </div>
    <header className="wrapped-top">
      <div className="wrapped-progress" aria-hidden="true">
        {stories.map((item, at) => <span className={at < index || (at === index && holds && !waitingForAnswer) ? "seen" : ""}
          key={`${item.id}:${at}`}>
          {at === index && !holds && <i style={{ animationDuration: `${storyDuration(item)}ms`,
            animationPlayState: paused || holding ? "paused" : "running" }} onAnimationEnd={() => step(1)} />}
        </span>)}
      </div>
      <div className="wrapped-controls">
        {story && <button type="button" aria-label="Play music as stories change" title="Play music as stories change"
          aria-pressed={music} onClick={() => setMusic(value => !value)}><Music size={18} /></button>}
        {story && <button type="button" aria-label={autoplayLabel} title={autoplayLabel} disabled={holds}
          onClick={() => setPaused(value => !value)}>
          {paused || holds ? <Play size={18} fill="currentColor" /> : <Pause size={18} fill="currentColor" />}
        </button>}
        <button ref={closeButton} type="button" aria-label="Close Wrapped" title="Close Wrapped" onClick={close}><X size={20} /></button>
      </div>
    </header>
    {story && layout ? <>
      <StoryContent key={`${story.id}:${index}`} story={story} layout={layout} playingUri={playingUri} summary={summary} genreBars={genreBars}
        reduceMotion={reduceMotion} answered={answered} onAnswer={setAnswered}
        onPlay={uri => {
          const song = story.songs.find(item => item.uri === uri);
          if (song?.preview || song?.startMs !== undefined) {
            setSelection(song);
            setMusic(true);
          } else playback.current?.playTrack(uri);
        }}
        onPick={song => { setSelection(song); setMusic(true); }}
        renderFeature={item => {
          if (!item.image && !(featureMatches && canvas)) return null;
          return <figure className={`wrapped-feature${featureMatches && canvas ? " has-canvas" : ""}`}>
            {featureMatches && canvas ? canvasArtwork() : <>
              <img src={item.image} alt="" draggable={false} />
              {featureMatches && motion && <MotionArtwork cover={motion} playing />}
            </>}
            {item.caption && <figcaption>{item.caption}</figcaption>}
          </figure>;
        }} />
      {story.save && <SaveButton key={story.save.uri} save={story.save} host={host} />}
      {(music || playingUri) && shownSoundtrack && <Soundtrack song={shownSoundtrack}
        onPlay={uri => playback.current?.playTrack(uri)}>
        {playingStory && renderCaptions(playingStory, preloadedLyrics)}
      </Soundtrack>}
    </> : error ? <div className="wrapped-status">
      <div className="wrapped-failure">
        <div className="wrapped-failure-icon" aria-hidden="true"><Disc3 size={38} /></div>
        <div role="alert"><h2>Wrapped couldn’t load</h2><p>{error}</p></div>
        <button type="button" onClick={() => {
          closeButton.current?.focus();
          setError("");
          setAttempt(value => value + 1);
        }}><RotateCw size={16} /> Try again</button>
      </div>
    </div> : <div className="wrapped-status" role="status">
      <div className="wrapped-loading"><LoaderCircle size={26} className="spin" aria-hidden="true" /><span>Loading Wrapped…</span></div>
    </div>}
  </section>;
}

function Soundtrack({ song, onPlay, children }: { song: WrappedSong; onPlay: (uri: string) => void; children?: ReactNode }) {
  return <aside className="wrapped-now" aria-label="Wrapped soundtrack">
    {children}
    <button type="button" className="wrapped-now-song" aria-label={`Play full song: ${song.title}`} title="Play full song in Spotify"
      onClick={() => onPlay(song.uri)}>
      {song.image && <img src={song.image} alt="" draggable={false} />}
      <span><strong>{song.title}</strong><small>{song.artists}</small></span>
    </button>
  </aside>;
}

function sameArtwork(one?: string, other?: string) {
  const suffix = /\/image\/[0-9a-f]{16}([0-9a-f]{24})/;
  const left = one?.match(suffix)?.[1];
  return !!left && left === other?.match(suffix)?.[1];
}

export function startWrapped(host: Host, renderCaptions: RenderCaptions) {
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "lyssna-wrapped-trigger";
  trigger.textContent = "Wrapped";
  trigger.title = "Open your Spotify Wrapped";
  let view: { element: HTMLElement; root: ReturnType<Host["mount"]>; account?: string } | undefined;
  let liveRecap: { account: string; wrapped: Wrapped } | undefined;

  function close(refocus = true) {
    if (!view) return;
    const current = view;
    view = undefined;
    current.root.unmount();
    current.element.remove();
    trigger.setAttribute("aria-expanded", "false");
    if (refocus) trigger.focus();
  }

  function toggle() {
    if (view) { close(); return; }
    const main = host.mainView();
    if (!main) return;
    const element = document.createElement("div");
    const shadow = element.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `${lyricsStyles}\n${styles}`;
    const mount = document.createElement("div");
    mount.className = "wrapped-mount";
    shadow.append(style, mount);
    main.append(element);
    const root = host.mount(mount);
    const account = host.spotifyUsername();
    view = { element, root, account };
    trigger.setAttribute("aria-expanded", "true");
    root.render(<WrappedView host={host} renderCaptions={renderCaptions}
      initialLiveRecap={liveRecap?.account === account ? liveRecap?.wrapped : undefined}
      onLiveRecap={wrapped => { if (account && host.spotifyUsername() === account) liveRecap = { account, wrapped }; }} close={close} />);
  }

  trigger.setAttribute("aria-expanded", "false");
  trigger.addEventListener("click", toggle);

  return {
    sync() {
      const path = host.viewLocation()?.split(/[?#]/)[0];
      const main = host.mainView();
      const account = host.spotifyUsername();
      if (liveRecap && liveRecap.account !== account) liveRecap = undefined;
      if (view && view.account !== account) close(false);
      const home = (!path || path === "/" || path === "/home" || path.startsWith("/home/"))
        ? main?.querySelector<HTMLElement>('[data-testid="home-page"]') : undefined;
      if (!home) {
        if (trigger.isConnected) trigger.remove();
        close(false);
        return;
      }
      const chips = home.querySelector(".main-home-filterChipsContainer .contentSpacing")
        ?? main?.querySelector(".main-home-filterChipsContainer .contentSpacing");
      const chip = chips?.querySelector('button[data-encore-id="chip"]');
      const parent = chip?.parentElement?.parentElement ?? chips ?? home.querySelector(".main-home-homeHeader") ?? home;
      if (trigger.parentElement !== parent) {
        if (parent === home) home.prepend(trigger);
        else parent.append(trigger);
      }
      if (view && main && view.element.parentElement !== main) main.append(view.element);
    },
    dispose() {
      close(false);
      trigger.removeEventListener("click", toggle);
      trigger.remove();
    },
  };
}
