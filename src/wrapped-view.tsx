import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, FolderOpen, Music, Pause, Play, X } from "lucide-react";
import type { Host } from "./host";
import { readSettings } from "./settings";
import { parseWrapped, storyDuration, wrappedFileLimit, wrappedHero, type Wrapped, type WrappedStory } from "./wrapped-data";
import styles from "./wrapped-view.css?inline";

const storagePrefix = "lyssna.wrapped.";

function savedWrapped(key?: string) {
  try {
    const stored = key && localStorage.getItem(key);
    return stored ? parseWrapped(stored) : undefined;
  } catch { return undefined; }
}

function WrappedView({ host, storageKey, close }: { host: Host; storageKey?: string; close: () => void }) {
  const [wrapped, setWrapped] = useState<Wrapped | undefined>(() => savedWrapped(storageKey));
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => readSettings().reduce_motion || window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [music, setMusic] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const input = useRef<HTMLInputElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const hasView = useRef(true);
  const importSequence = useRef(0);
  const stories = wrapped?.stories ?? [];
  const story = stories[index];
  const songUri = (story?.audio ?? story?.songs[0])?.uri;

  useEffect(() => {
    hasView.current = true;
    closeButton.current?.focus();
    return () => { hasView.current = false; };
  }, []);

  useEffect(() => {
    if (!music || !songUri) return;
    if (host.track()?.id === songUri.slice("spotify:track:".length) && host.playing()) return;
    void host.playTrack(songUri).catch(() => host.notifyError("Spotify couldn’t play the Wrapped track."));
  }, [host, music, songUri]);

  async function importFile(file?: File) {
    if (!file) return;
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
      setWrapped(next);
      setIndex(0);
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
    setWrapped(undefined);
    setMusic(false);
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
      <StoryCard story={story} index={index} onPlay={uri => void host.playTrack(uri)
        .catch(() => host.notifyError("Spotify couldn’t play the Wrapped track."))} />
      <footer className="wrapped-footer">
        <button type="button" aria-label="Previous story" onClick={() => step(-1)} disabled={index === 0}><ChevronLeft size={21} /></button>
        <span aria-live="polite">{index + 1} / {stories.length}</span>
        <button type="button" aria-label="Next story" onClick={() => step(1)} disabled={index === stories.length - 1}><ChevronRight size={21} /></button>
        {storageKey && <button type="button" className="wrapped-remove" onClick={forget}>Remove saved Wrapped</button>}
      </footer>
    </> : <div className="wrapped-empty">
      <p>Export your Wrapped from Lyssna App, then open the file here.</p>
      <button type="button" onClick={() => input.current?.click()}><FolderOpen size={19} /> Open Wrapped file</button>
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
  let view: { element: HTMLElement; root: ReturnType<Host["mount"]> } | undefined;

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
    view = { element, root };
    trigger.setAttribute("aria-expanded", "true");
    const account = host.spotifyUsername();
    root.render(<WrappedView host={host} storageKey={account ? storagePrefix + encodeURIComponent(account) : undefined} close={close} />);
  }

  trigger.setAttribute("aria-expanded", "false");
  trigger.addEventListener("click", toggle);

  return {
    sync() {
      const path = host.viewLocation()?.split(/[?#]/)[0];
      const main = host.mainView();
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
