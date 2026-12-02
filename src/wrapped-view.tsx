import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, FolderOpen, LoaderCircle, Music, Pause, Play, X } from "lucide-react";
import type { Host } from "./host";
import { readSettings } from "./settings";
import { parseWrapped, storyDuration, wrappedFileLimit, wrappedHero, wrappedStorySong, type Wrapped, type WrappedStory } from "./wrapped-data";
import { loadSpotifyWrapped } from "./wrapped-spotify";
import styles from "./wrapped-view.css?inline";

const storagePrefix = "lyssna.wrapped.";

function savedWrapped(key?: string) {
  try {
    const stored = key && localStorage.getItem(key);
    return stored ? parseWrapped(stored) : undefined;
  } catch { return undefined; }
}

function WrappedView({ host, storageKey, initialLiveRecap, onLiveRecap, close }: {
  host: Host; storageKey?: string; initialLiveRecap?: Wrapped; onLiveRecap: (recap: Wrapped) => void; close: () => void;
}) {
  const [liveRecap, setLiveRecap] = useState(initialLiveRecap);
  const [recap, setRecap] = useState(() => initialLiveRecap
    ? { wrapped: initialLiveRecap, saved: false }
    : { wrapped: savedWrapped(storageKey), saved: !!storageKey });
  const [showLoad, setShowLoad] = useState(false);
  const [loading, setLoading] = useState(false);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => readSettings().reduce_motion || window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [music, setMusic] = useState(true);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const input = useRef<HTMLInputElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const loadButton = useRef<HTMLButtonElement>(null);
  const loadRequest = useRef<AbortController | undefined>(undefined);
  const hasView = useRef(true);
  const importSequence = useRef(0);
  const playback = useRef(Promise.resolve());
  const lastSoundtrack = useRef<string | undefined>(undefined);
  const stories = recap.wrapped?.stories ?? [];
  const story = showLoad ? undefined : stories[index];
  const hasStory = !!story;
  const soundtrack = story && wrappedStorySong(story);
  const songUri = soundtrack?.uri;

  useEffect(() => {
    hasView.current = true;
    return () => {
      hasView.current = false;
      loadRequest.current?.abort();
    };
  }, []);

  useEffect(() => {
    (hasStory ? closeButton : loadButton).current?.focus();
  }, [hasStory]);

  useEffect(() => {
    if (!music) {
      lastSoundtrack.current = undefined;
      return;
    }
    if (!songUri) return;
    let active = true;
    playback.current = playback.current.then(async () => {
      if (!active || lastSoundtrack.current === songUri) return;
      if (host.track()?.id === songUri.slice("spotify:track:".length)) {
        if (!host.playing()) await host.toggle();
      } else {
        await host.playTrack(songUri);
      }
      lastSoundtrack.current = songUri;
    }).catch(() => { if (active) host.notifyError("Spotify couldn’t play the Wrapped track."); });
    return () => { active = false; };
  }, [host, music, songUri]);

  function playTrack(uri: string) {
    playback.current = playback.current.then(() => {
      if (hasView.current) return host.playTrack(uri);
    }).catch(() => { if (hasView.current) host.notifyError("Spotify couldn’t play the Wrapped track."); });
  }

  async function loadFromSpotify() {
    if (loadRequest.current) return;
    if (liveRecap) {
      setRecap({ wrapped: liveRecap, saved: false });
      setIndex(0);
      setShowLoad(false);
      setNotice(undefined);
      return;
    }
    const controller = new AbortController();
    loadRequest.current = controller;
    ++importSequence.current;
    setLoading(true);
    setNotice(undefined);
    try {
      const wrapped = await loadSpotifyWrapped(controller.signal);
      if (controller.signal.aborted) return;
      onLiveRecap(wrapped);
      setLiveRecap(wrapped);
      setRecap({ wrapped, saved: false });
      setIndex(0);
      setShowLoad(false);
    } catch (error) {
      if (!controller.signal.aborted) {
        setNotice({ text: error instanceof Error ? error.message : "Couldn’t load Wrapped.", error: true });
      }
    } finally {
      if (loadRequest.current === controller) {
        loadRequest.current = undefined;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
  }

  async function importFile(file?: File) {
    if (!file || loadRequest.current) return;
    const sequence = ++importSequence.current;
    try {
      if (file.size > wrappedFileLimit) throw new Error("This Wrapped file is too large.");
      const next = parseWrapped(await file.text());
      if (!hasView.current || sequence !== importSequence.current) return;
      let saved = false;
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
          saved = true;
        } catch { /* Keep the imported recap open even when storage is unavailable. */ }
      }
      setRecap({ wrapped: next, saved });
      setIndex(0);
      setShowLoad(false);
      setNotice(saved ? undefined : { text: "Wrapped is available until you close this view." });
    } catch (error) {
      if (hasView.current && sequence === importSequence.current) {
        setNotice({ text: error instanceof Error ? error.message : "Couldn’t open this Wrapped file.", error: true });
      }
    }
  }

  function forget() {
    ++importSequence.current;
    try { if (storageKey) localStorage.removeItem(storageKey); }
    catch { setNotice({ text: "Couldn’t remove the saved Wrapped file.", error: true }); return; }
    setIndex(0);
    setRecap({ wrapped: undefined, saved: false });
    setNotice(undefined);
    closeButton.current?.focus();
  }

  function step(delta: number) {
    const next = index + delta;
    if (next >= 0 && next < stories.length) setIndex(next);
    else if (next >= stories.length) setPaused(true);
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") close();
    else if (!story) return;
    else if (event.key === "ArrowLeft") step(-1);
    else if (event.key === "ArrowRight") step(1);
    else if (event.key === " " && !(event.target instanceof HTMLButtonElement)) setPaused(value => !value);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const storyStyle = {
    "--wrapped-bg": story?.background ?? "#171522",
    "--wrapped-accent": story?.accent ?? "#b5a0f4",
    "--wrapped-grain": story?.texture ? `url(${JSON.stringify(story.texture)})` : "none",
  } as CSSProperties;

  return <section className="wrapped-view" aria-label="Your Spotify Wrapped" style={storyStyle} onKeyDown={keys}>
    <input ref={input} type="file" accept=".json,application/json" hidden onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      void importFile(file);
    }} />
    <header className="wrapped-header">
      <strong>Your Wrapped</strong>
      {story && <button type="button" aria-label="Play music as stories change" title="Play music as stories change"
        aria-pressed={music} onClick={() => setMusic(value => !value)}><Music size={18} /></button>}
      {story && <button type="button" aria-label={paused ? "Resume stories" : "Pause stories"} title={paused ? "Resume stories" : "Pause stories"}
        onClick={() => setPaused(value => !value)}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>}
      {story && <button type="button" aria-label="Import another Wrapped file" title="Import another Wrapped file"
        onClick={() => input.current?.click()}><FolderOpen size={18} /></button>}
      {story && recap.wrapped !== liveRecap && <button type="button" onClick={() => { setNotice(undefined); setShowLoad(true); }}>
        {liveRecap ? "View Spotify recap" : "Load from Spotify"}
      </button>}
      <button ref={closeButton} type="button" aria-label="Close Wrapped" title="Close Wrapped" onClick={close}><X size={21} /></button>
    </header>
    {notice && <p className="wrapped-notice" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    {story ? <>
      <div className="wrapped-progress" aria-hidden="true">
        {stories.map((item, at) => <span className={at < index ? "seen" : ""} key={`${item.id}:${at}`}>
          {at === index && <i style={{ animationDuration: `${storyDuration(item)}ms`, animationPlayState: paused ? "paused" : "running" }}
            onAnimationEnd={() => step(1)} />}
        </span>)}
      </div>
      <StoryCard story={story} index={index} onPlay={playTrack} />
      {music && soundtrack && <div className="wrapped-soundtrack" aria-label="Story soundtrack">
        {soundtrack.image && <img src={soundtrack.image} alt="" />}
        <span><strong>{soundtrack.title}</strong><small>{soundtrack.artists}</small></span>
      </div>}
      <footer className="wrapped-footer">
        <button type="button" aria-label="Previous story" onClick={() => step(-1)} disabled={index === 0}><ChevronLeft size={21} /></button>
        <span aria-live="polite">{index + 1} / {stories.length}</span>
        <button type="button" aria-label="Next story" onClick={() => step(1)} disabled={index === stories.length - 1}><ChevronRight size={21} /></button>
        {recap.saved && <button type="button" className="wrapped-remove" onClick={forget}>Remove saved Wrapped</button>}
      </footer>
    </> : <div className="wrapped-empty">
      {!liveRecap && <p id="wrapped-spotify-consent">Lyssna sends your current Spotify access token to its API to fetch your recap from Spotify. The API discards the token and recap after the lookup.</p>}
      <button ref={loadButton} className="wrapped-load" type="button" disabled={loading}
        aria-describedby={liveRecap ? undefined : "wrapped-spotify-consent"} onClick={() => void loadFromSpotify()}>
        {loading ? <><LoaderCircle size={18} className="wrapped-loading-icon" /> Loading from Spotify…</>
          : liveRecap ? "View Spotify recap" : "Load from Spotify"}
      </button>
      {loading && <span className="wrapped-loading-status" role="status">Fetching your Wrapped stories</span>}
      <button type="button" disabled={loading} onClick={() => input.current?.click()}><FolderOpen size={17} /> Open Wrapped file</button>
      {showLoad && <button type="button" disabled={loading} onClick={() => { setNotice(undefined); setShowLoad(false); }}>Back to imported recap</button>}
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

export function startWrapped(host: Host) {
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
    style.textContent = styles;
    const mount = document.createElement("div");
    mount.className = "wrapped-mount";
    shadow.append(style, mount);
    main.append(element);
    const root = host.mount(mount);
    const account = host.spotifyUsername();
    view = { element, root, account };
    trigger.setAttribute("aria-expanded", "true");
    root.render(<WrappedView host={host} storageKey={account ? storagePrefix + encodeURIComponent(account) : undefined}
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
