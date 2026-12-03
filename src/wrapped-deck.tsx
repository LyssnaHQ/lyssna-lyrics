import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Disc3, Play, RotateCw, UserRound } from "lucide-react";
import { spotifySongKey } from "./spotify-song";
import { spotifyTrackMetadata } from "./spotify-track-metadata";
import type { WrappedSong } from "./wrapped-data";
import type { WrappedEntry } from "./wrapped-layout";

const nameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function WrappedDeck({ kind, entries, songs, style, onPick }: {
  kind: "artist" | "album";
  entries: WrappedEntry[];
  songs: WrappedSong[];
  style: CSSProperties;
  onPick(song: WrappedSong): void;
}) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [albums, setAlbums] = useState<ReadonlyMap<string, WrappedSong>>();
  const [direction, setDirection] = useState(1);
  const swipe = useRef<{ x: number; y: number; pointer: number }>(undefined);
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

  function trackFor(item: WrappedEntry) {
    if (kind === "artist") return songs.find(song => song.uri === item.uri);
    return albums?.get(item.title) ?? songs.find(song => item.image && song.image === item.image);
  }

  function choose(next: number) {
    if (next < 0 || next >= entries.length || index === next) return;
    setFlipped(false);
    setDirection(next > index ? 1 : -1);
    setIndex(next);
    const song = trackFor(entries[next]);
    if (song) onPick(song);
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: entries.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    choose(next);
  }

  function resetSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = swipe.current;
    if (!start || start.pointer !== event.pointerId) return;
    swipe.current = undefined;
    const stage = event.currentTarget;
    delete stage.dataset.dragging;
    stage.style.removeProperty("--sleeve-drag");
    return start;
  }

  const gesture = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || !event.isPrimary) return;
      swipe.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const start = swipe.current;
      if (kind !== "album" || start?.pointer !== event.pointerId) return;
      const delta = event.clientX - start.x;
      if (Math.abs(delta) <= Math.abs(event.clientY - start.y)) return;
      event.currentTarget.dataset.dragging = "";
      const edge = delta > 0 ? index === 0 : index === entries.length - 1;
      event.currentTarget.style.setProperty("--sleeve-drag", `${delta * (edge ? .22 : .7)}px`);
    },
    onPointerCancel: resetSwipe,
    onLostPointerCapture: resetSwipe,
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const start = resetSwipe(event);
      if (!start) return;
      const delta = event.clientX - start.x;
      if (Math.abs(delta) >= 40 && Math.abs(delta) > Math.abs(event.clientY - start.y)) choose(index + (delta < 0 ? 1 : -1));
    },
  };

  const track = trackFor(entry);
  const canFlip = kind === "artist" && !!entry.details?.length;
  const albumPreviews = kind === "album" ? entries.slice(index + 1, index + 3).reverse() : [];
  return <section className={`wrapped-deck ${kind}`} aria-label={title} data-playable="" style={style} onKeyDown={keys}>
    {kind === "album" ? <>
      <div className="wrapped-deck-swipe wrapped-album-stack" aria-hidden="true" {...gesture}>
        {albumPreviews.map((item, at) => <div key={`${item.title}:${at}`}
          className={`wrapped-album-sleeve ${albumPreviews.length - at > 1 ? "back" : "middle"}`}>
          <AlbumArtwork entry={item} />
        </div>)}
        <div className="wrapped-album-sleeve front">
          <div className="wrapped-album-art-enter" key={index} style={{ "--swipe-direction": direction } as CSSProperties}>
            <AlbumArtwork entry={entry} />
          </div>
        </div>
      </div>
      <div className="wrapped-album-caption" aria-live="polite">
        <span className="wrapped-deck-place">#{entry.rank ?? index + 1}</span>
        <h2>{entry.title}</h2>
        {entry.sub && <p>{entry.sub}</p>}
        {entry.note && <p>{entry.note}</p>}
      </div>
    </> : <div className="wrapped-deck-swipe" {...gesture}>
      <div className="wrapped-deck-card" key={`${entry.title}:${flipped}`}>
        <div className="wrapped-deck-card-heading">
          <span className="wrapped-deck-place">#{entry.rank ?? index + 1}</span>
          <h2>{entry.title}</h2>
          {entry.sub && <p>{entry.sub}</p>}
        </div>
        {flipped ? <dl className="wrapped-deck-stats">
          {entry.details?.map(({ label, value }, at) => <div key={`${label}:${at}`}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl> : <>
          <div className="wrapped-deck-art">
            {entry.image ? <img src={entry.image} alt="" draggable={false} /> : <UserRound aria-hidden="true" />}
          </div>
          {entry.note && <p className="wrapped-deck-note">{entry.note}</p>}
        </>}
      </div>
    </div>}
    <div className="wrapped-deck-actions">
      {canFlip && <button type="button" onClick={() => setFlipped(value => !value)}>
        <RotateCw size={15} aria-hidden="true" />{flipped ? "Show portrait" : "Flip for stats"}</button>}
      {track && <button type="button" onClick={() => onPick(track)}><Play size={15} aria-hidden="true" />Play {track.title}</button>}
    </div>
    {entries.length > 1 && <nav className="wrapped-deck-nav" aria-label={title}>
      <button type="button" disabled={index === 0} onClick={() => choose(index - 1)} aria-label={`Previous ${kind}`}><ChevronLeft /></button>
      {entries.map((item, at) => <button type="button" key={`${item.title}:${at}`} aria-pressed={at === index}
        className={kind === "album" ? "wrapped-album-dot" : undefined}
        aria-label={`${item.rank ?? at + 1}. ${item.title}`} title={item.title} onClick={() => choose(at)}>
        {kind === "artist" && (item.rank ?? at + 1)}</button>)}
      <button type="button" disabled={index === entries.length - 1} onClick={() => choose(index + 1)} aria-label={`Next ${kind}`}><ChevronRight /></button>
    </nav>}
  </section>;
}

function AlbumArtwork({ entry }: { entry: WrappedEntry }) {
  return entry.image ? <img src={entry.image} alt="" draggable={false} /> : <Disc3 aria-hidden="true" />;
}
