import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Disc3, MicVocal, Play, RotateCw, UserRound } from "lucide-react";
import { spotifySongKey } from "./spotify-song";
import { spotifyTrackMetadata } from "./spotify-track-metadata";
import type { WrappedSong } from "./wrapped-data";
import type { WrappedEntry } from "./wrapped-layout";

const nameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function WrappedDeck({ kind, entries, songs, pack, style, onPick, reduceMotion }: {
  kind: "artist" | "album";
  entries: WrappedEntry[];
  songs: WrappedSong[];
  pack: boolean;
  style: CSSProperties;
  reduceMotion: boolean;
  onPick(song: WrappedSong): void;
}) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [opened, setOpened] = useState(false);
  const [albums, setAlbums] = useState<ReadonlyMap<string, WrappedSong>>();
  const flipButton = useRef<HTMLButtonElement>(null);
  const swipe = useRef<{ x: number; y: number; pointer: number }>(undefined);
  const albumStack = useRef<HTMLDivElement>(null);
  const dismissTimer = useRef(0);
  const entry = entries[index];
  const title = kind === "artist" ? "Top artists" : "Top albums";

  useEffect(() => {
    if (kind !== "album") return;
    let live = true;
    void Promise.all(songs.map(async song => {
      const key = spotifySongKey(song.uri);
      const data = key ? await spotifyTrackMetadata(key).catch(() => undefined) : undefined;
      return { song, album: data?.album?.name };
    })).then(candidates => {
      if (!live) return;
      const matches = entries.flatMap(item => {
        const name = nameKey(item.title);
        const track = candidates.find(({ song, album }) => album && nameKey(album) === name &&
          (!item.sub || song.artists.split(/,\s*/).some(artist => nameKey(artist) === nameKey(item.sub!))));
        return track ? [[item.title, track.song] as const] : [];
      });
      setAlbums(new Map(matches));
    });
    return () => { live = false; };
  }, [kind, entries, songs]);
  useEffect(() => () => window.clearTimeout(dismissTimer.current), []);
  useEffect(() => {
    if (!pack) return;
    for (const card of entries) if (card.image) new Image().src = card.image;
  }, [pack, entries]);
  useEffect(() => {
    if (opened) flipButton.current?.focus({ preventScroll: true });
  }, [opened]);

  function trackFor(item: WrappedEntry) {
    if (kind === "artist") return songs.find(song => song.uri === item.uri);
    return albums?.get(item.title) ?? songs.find(song => item.image && song.image === item.image);
  }

  function choose(next: number) {
    const nextEntry = entries[next];
    if (next === index || (!nextEntry && (kind !== "album" || next !== entries.length))) return;
    setFlipped(false);
    setIndex(next);
    const song = nextEntry && trackFor(nextEntry);
    if (song) onPick(song);
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    if (kind === "album") {
      if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ") || !albumStack.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) dismissAlbum(albumStack.current, 0, -70);
      return;
    }
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: entries.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    choose(next);
  }

  function moveSleeve(stage: HTMLDivElement, x: number, y: number) {
    stage.style.setProperty("--sleeve-x", `${x}px`);
    stage.style.setProperty("--sleeve-y", `${y}px`);
    stage.style.setProperty("--sleeve-tilt", `${Math.max(-14, Math.min(14, x / 18))}deg`);
  }

  function dismissAlbum(stage: HTMLDivElement, x: number, y: number) {
    if (dismissTimer.current || swipe.current) return;
    if (reduceMotion) { choose(index + 1); return; }
    const distance = Math.hypot(x, y);
    const travel = 1 + stage.clientWidth / distance;
    stage.dataset.dismissing = "";
    moveSleeve(stage, x * travel, y * travel);
    dismissTimer.current = window.setTimeout(() => {
      dismissTimer.current = 0;
      delete stage.dataset.dismissing;
      moveSleeve(stage, 0, 0);
      choose(index + 1);
    }, 220);
  }

  function resetSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = swipe.current;
    if (!start || start.pointer !== event.pointerId) return;
    swipe.current = undefined;
    const stage = event.currentTarget;
    delete stage.dataset.dragging;
    if (kind === "album") moveSleeve(stage, 0, 0);
    return start;
  }

  const gesture = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || !event.isPrimary || dismissTimer.current) return;
      swipe.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const start = swipe.current;
      if (kind !== "album" || start?.pointer !== event.pointerId) return;
      event.currentTarget.dataset.dragging = "";
      moveSleeve(event.currentTarget, event.clientX - start.x, event.clientY - start.y);
    },
    onPointerCancel: resetSwipe,
    onLostPointerCapture: resetSwipe,
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const start = resetSwipe(event);
      if (!start) return;
      const x = event.clientX - start.x;
      const y = event.clientY - start.y;
      if (kind === "album") {
        if (Math.hypot(x, y) >= 44) dismissAlbum(event.currentTarget, x, y);
      } else if (Math.abs(x) >= 40 && Math.abs(x) > Math.abs(y)) choose(index + (x < 0 ? 1 : -1));
    },
  };

  const track = entry && trackFor(entry);
  const canFlip = kind === "artist" && !!entry?.details?.length;
  const albumPreviews = kind === "album" ? entries.slice(index + 1, index + 3).reverse() : [];
  const albumLabel = entry ? `${entry.title}. Drag the cover away or press Enter to reveal the next album.` : title;
  if (pack && !opened) return <button className="wrapped-pack" type="button" style={style}
    onClick={() => {
      setOpened(true);
      if (track) onPick(track);
    }}>
    <span className="wrapped-pack-brand"><MicVocal aria-hidden="true" /> Lyssna Lyrics</span>
    <strong>Top {entries.length}<br />artists</strong>
    <span className="wrapped-pack-label">Open pack</span>
  </button>;

  return <section className={`wrapped-deck ${kind}${pack ? " artist-pack" : ""}`} aria-label={kind === "album" ? albumLabel : title}
    tabIndex={kind === "album" ? 0 : undefined} data-playable={entry ? "" : undefined} style={style} onKeyDown={keys}>
    {!entry ? <p className="wrapped-album-empty" role="status">All albums viewed</p> : kind === "album" ? <>
      <div className="wrapped-deck-swipe wrapped-album-stack" ref={albumStack} aria-hidden="true" {...gesture}>
        {albumPreviews.map((item, at) => <div key={`${item.title}:${at}`}
          className={`wrapped-album-sleeve ${albumPreviews.length - at > 1 ? "back" : "middle"}`}>
          <AlbumArtwork entry={item} />
        </div>)}
        <div className="wrapped-album-sleeve front" key={`front:${index}`}>
          <AlbumArtwork entry={entry} />
        </div>
      </div>
      <div className="wrapped-album-caption" aria-live="polite">
        <span className="wrapped-deck-place">#{entry.rank ?? index + 1}</span>
        <h2>{entry.title}</h2>
        {entry.sub && <p>{entry.sub}</p>}
        {entry.note && <p>{entry.note}</p>}
      </div>
    </> : <div className="wrapped-deck-swipe" aria-live="polite" {...gesture}>
      <div className="wrapped-deck-card" key={`${entry.title}:${flipped}`} data-flipped={flipped}>
        <div className="wrapped-deck-card-heading">
          <span className="wrapped-deck-place">#{entry.rank ?? index + 1}</span>
          <h2>{entry.title}</h2>
          {entry.sub && <p>{entry.sub}</p>}
        </div>
        {flipped ? <div className="wrapped-deck-back">
          {pack && entry.extra && <img src={entry.extra.image} alt="" draggable={false} />}
          <dl className="wrapped-deck-stats">
            {entry.details?.map(({ label, value }, at) => <div key={`${label}:${at}`}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          {pack && entry.note && <p>{entry.note}</p>}
        </div> : <>
          <div className="wrapped-deck-art">
            {entry.image ? <img src={entry.image} alt="" draggable={false} /> : <UserRound aria-hidden="true" />}
          </div>
          {!pack && entry.note && <p className="wrapped-deck-note">{entry.note}</p>}
        </>}
      </div>
    </div>}
    <div className="wrapped-deck-actions">
      {canFlip && <button ref={flipButton} type="button" onClick={() => setFlipped(value => !value)}>
        <RotateCw size={15} aria-hidden="true" />{flipped ? "Show portrait" : pack ? "Flip card" : "Flip for stats"}</button>}
      {track && <button type="button" onClick={() => onPick(track)}><Play size={15} aria-hidden="true" />Play {track.title}</button>}
    </div>
    {kind === "artist" && entries.length > 1 && <nav className="wrapped-deck-nav" aria-label={title}>
      <button type="button" disabled={index === 0} onClick={() => choose(index - 1)} aria-label={`Previous ${kind}`}><ChevronLeft /></button>
      {entries.map((item, at) => <button type="button" key={`${item.title}:${at}`} aria-pressed={at === index}
        aria-label={`${item.rank ?? at + 1}. ${item.title}`} title={item.title} onClick={() => choose(at)}>
        {item.rank ?? at + 1}</button>)}
      <button type="button" disabled={index === entries.length - 1} onClick={() => choose(index + 1)} aria-label={`Next ${kind}`}><ChevronRight /></button>
    </nav>}
  </section>;
}

function AlbumArtwork({ entry }: { entry: WrappedEntry }) {
  return entry.image ? <img src={entry.image} alt="" draggable={false} /> : <Disc3 aria-hidden="true" />;
}
