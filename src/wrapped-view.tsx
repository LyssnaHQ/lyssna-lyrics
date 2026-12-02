import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Disc3, LoaderCircle, Music, Pause, Play, RotateCw, X } from "lucide-react";
import type { Host } from "./host";
import { readSettings } from "./settings";
import { storyDuration, wrappedHero, wrappedStoryHolds, wrappedStorySong, type Wrapped, type WrappedStory } from "./wrapped-data";
import { loadSpotifyWrapped } from "./wrapped-spotify";
import { createWrappedPlayback, type WrappedPlaybackState } from "./wrapped-playback";
import lyricsStyles from "./lyssna/lyrics.css?inline";
import styles from "./wrapped-view.css?inline";

type RenderCaptions = (playback: WrappedPlaybackState) => ReactNode;

function WrappedView({ host, renderCaptions, initialLiveRecap, onLiveRecap, close }: {
  host: Host; renderCaptions: RenderCaptions; initialLiveRecap?: Wrapped; onLiveRecap: (recap: Wrapped) => void; close: () => void;
}) {
  const [recap, setRecap] = useState(initialLiveRecap);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => readSettings().reduce_motion || window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [music, setMusic] = useState(true);
  const [playingStory, setPlayingStory] = useState<WrappedPlaybackState>();
  const closeButton = useRef<HTMLButtonElement>(null);
  const playback = useRef<ReturnType<typeof createWrappedPlayback> | undefined>(undefined);
  const stories = recap?.stories ?? [];
  const story = stories[index];
  const soundtrack = story && wrappedStorySong(story);
  const holds = !!story && wrappedStoryHolds(stories, index);
  const autoplayLabel = holds ? "This recap card advances manually" : paused ? "Resume stories" : "Pause stories";

  useEffect(() => {
    closeButton.current?.focus();
    const player = createWrappedPlayback(host, setPlayingStory);
    playback.current = player;
    return () => {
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
    }, error => {
      if (!controller.signal.aborted) {
        setError(error instanceof Error ? error.message : "Try again in a moment.");
      }
    });
    return () => controller.abort();
  }, [initialLiveRecap, attempt, onLiveRecap]);

  useEffect(() => {
    if (!music) playback.current?.stop();
    else if (soundtrack) playback.current?.follow(soundtrack);
  }, [host, music, soundtrack, story]);

  function step(delta: number) {
    const next = index + delta;
    if (next >= 0 && next < stories.length) setIndex(next);
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") close();
    else if (!story) return;
    else if (event.key === "ArrowLeft") step(-1);
    else if (event.key === "ArrowRight") step(1);
    else if (event.key === " " && !holds && !(event.target instanceof HTMLButtonElement)) setPaused(value => !value);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  function clickStory(event: MouseEvent<HTMLElement>, direction: number) {
    if (!story || !(event.target instanceof Element) || event.target.closest("button, a")) return;
    event.preventDefault();
    event.stopPropagation();
    step(direction);
  }

  const storyStyle = {
    "--wrapped-bg": story?.background ?? "#171522",
    "--wrapped-accent": story?.accent ?? "#b5a0f4",
    "--wrapped-grain": story?.texture ? `url(${JSON.stringify(story.texture)})` : "none",
  } as CSSProperties;

  return <section className="wrapped-view" aria-label="Your Spotify Wrapped" style={storyStyle} onKeyDown={keys}
    onClick={event => clickStory(event, 1)} onContextMenu={event => clickStory(event, -1)}>
    <header className="wrapped-header">
      <strong>Your Wrapped</strong>
      {story && <button type="button" aria-label="Play music as stories change" title="Play music as stories change"
        aria-pressed={music} onClick={() => setMusic(value => !value)}><Music size={18} /></button>}
      {story && <button type="button" aria-label={autoplayLabel} title={autoplayLabel} aria-disabled={holds || undefined}
        onClick={() => { if (!holds) setPaused(value => !value); }}>
        {paused || holds ? <Play size={18} /> : <Pause size={18} />}
      </button>}
      <button ref={closeButton} type="button" aria-label="Close Wrapped" title="Close Wrapped" onClick={close}><X size={21} /></button>
    </header>
    {story ? <>
      <div className="wrapped-progress" aria-hidden="true">
        {stories.map((item, at) => <span className={at < index || (at === index && holds) ? "seen" : ""} key={`${item.id}:${at}`}>
          {at === index && !holds && <i style={{ animationDuration: `${storyDuration(item)}ms`, animationPlayState: paused ? "paused" : "running" }}
            onAnimationEnd={() => step(1)} />}
        </span>)}
      </div>
      <StoryCard story={story} index={index} onPlay={uri => playback.current?.playTrack(uri)} />
      {playingStory && renderCaptions(playingStory)}
      {music && soundtrack && <button type="button" className="wrapped-soundtrack"
        aria-label={`Play full song: ${soundtrack.title}`} title="Play full song in Spotify"
        onClick={() => playback.current?.playTrack(soundtrack.uri)}>
        {soundtrack.image && <img src={soundtrack.image} alt="" />}
        <span><strong>{soundtrack.title}</strong><small>{soundtrack.artists}</small></span>
      </button>}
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
      <LoaderCircle size={26} className="wrapped-loading-icon" aria-hidden="true" />
      <span>Loading Wrapped…</span>
    </div>}
  </section>;
}

function StoryCard({ story, index, onPlay }: { story: WrappedStory; index: number; onPlay: (uri: string) => void }) {
  const hero = wrappedHero(story);
  const songs = story.songs.length ? story.songs : story.audio ? [story.audio] : [];
  const songLabels = new Set(songs.flatMap(({ title, artists }) => [title, artists, `${title} by ${artists}`]));
  const songImages = new Set(songs.flatMap(({ image }) => image ?? []));
  const lines = story.lines.filter(line => !songLabels.has(line.text));
  const pictures = story.pictures.filter(picture => !songImages.has(picture.url)).slice(0, 6);
  return <div className="wrapped-scroll" key={`${story.id}:${index}`}>
    <article className="wrapped-story" aria-label={story.label || `Story ${index + 1}`}>
      {hero && <div className="wrapped-hero">
        <strong>{hero.value.toLocaleString()}</strong>
        {hero.label && <span>{hero.label}</span>}
      </div>}
      {lines.map((line, at) => <p key={at} className={line.size >= 1 && line.size <= 4 || at === 0 ? "heading" : ""}
        style={line.boxed ? { "--wrapped-box": line.boxed } as CSSProperties : undefined}><span>{line.text}</span></p>)}
      {!!pictures.length && <div className="wrapped-pictures">
        {pictures.map((picture, at) => <figure key={`${picture.url}:${at}`}>
          <img src={picture.url} alt={picture.alt ?? ""} draggable={false} />
          {picture.alt && <figcaption>{picture.alt}</figcaption>}
        </figure>)}
      </div>}
      {!!songs.length && <ol className="wrapped-songs">
        {songs.map((track, at) => <li key={`${track.uri}:${at}`}>
          <button type="button" onClick={() => onPlay(track.uri)}>
            {track.image ? <img src={track.image} alt="" draggable={false} /> : <Play size={18} />}
            <span><strong>{track.title}</strong><small>{track.artists}</small></span>
            <Play size={16} aria-hidden="true" />
          </button>
        </li>)}
      </ol>}
    </article>
  </div>;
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
