import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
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
  const swipe = useRef<{ x: number; y: number }>(undefined);
  const entry = entries[index];
  const ArtistOrAlbum = kind === "artist" ? UserRound : Disc3;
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

  const track = trackFor(entry);
  const canFlip = kind === "artist" && !!entry.details?.length;
  return <section className={`wrapped-deck ${kind}`} aria-label={title} data-playable="" style={style} onKeyDown={keys}>
    <div className="wrapped-deck-swipe" onPointerDown={event => { swipe.current = { x: event.clientX, y: event.clientY }; }}
      onPointerCancel={() => { swipe.current = undefined; }} onPointerUp={event => {
        const start = swipe.current;
        const delta = start ? event.clientX - start.x : 0;
        if (!start || Math.abs(delta) < 40 || Math.abs(delta) < Math.abs(event.clientY - start.y)) return;
        choose(index + (delta < 0 ? 1 : -1));
      }}>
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
            {entry.image ? <img src={entry.image} alt="" draggable={false} /> : <ArtistOrAlbum aria-hidden="true" />}
          </div>
          {entry.note && <p className="wrapped-deck-note">{entry.note}</p>}
        </>}
      </div>
    </div>
    <div className="wrapped-deck-actions">
      {canFlip && <button type="button" onClick={() => setFlipped(value => !value)}>
        <RotateCw size={15} aria-hidden="true" />{flipped ? "Show portrait" : "Flip for stats"}</button>}
      {track && <button type="button" onClick={() => onPick(track)}><Play size={15} aria-hidden="true" />Play {track.title}</button>}
    </div>
    {entries.length > 1 && <nav className="wrapped-deck-nav" aria-label={title}>
      <button type="button" disabled={index === 0} onClick={() => choose(index - 1)} aria-label={`Previous ${kind}`}><ChevronLeft /></button>
      {entries.map((item, at) => <button type="button" key={`${item.title}:${at}`} aria-pressed={at === index}
        aria-label={`${item.rank ?? at + 1}. ${item.title}`} title={item.title} onClick={() => choose(at)}>{item.rank ?? at + 1}</button>)}
      <button type="button" disabled={index === entries.length - 1} onClick={() => choose(index + 1)} aria-label={`Next ${kind}`}><ChevronRight /></button>
    </nav>}
  </section>;
}
