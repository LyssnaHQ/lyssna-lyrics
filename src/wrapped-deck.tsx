import { ignoreFailure } from "./ignore-failure";
import { useLatest } from "./component-refs";
import { focusWithoutScroll } from "./focus";
import { cancelEvent, preventDefault } from "./listen";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Disc3, MicVocal, Play, RotateCw, UserRound } from "lucide-react";
import { IS_MAC } from "./creator/environment";
import { spotifySongKey } from "./spotify-song";
import { spotifyTrackMetadata } from "./spotify-track-metadata";
import type { WrappedPackArt, WrappedSong } from "./wrapped-data";
import type { WrappedEntry } from "./wrapped-layout";
import { watchWrappedWheel } from "./wrapped-wheel";

const nameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const packOpenMs = 520;
const swipeMs = 280;

export function WrappedDeck({ kind, entries, songs, pack, packArt, style, onPick, onComplete, reduceMotion }: {
  kind: "artist" | "album";
  entries: WrappedEntry[];
  songs: WrappedSong[];
  pack: boolean;
  packArt?: WrappedPackArt;
  style: CSSProperties;
  reduceMotion: boolean;
  onPick(song: WrappedSong): void;
  onComplete(): void;
}) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [opened, setOpened] = useState(false);
  const [opening, setOpening] = useState(false);
  const [albums, setAlbums] = useState<ReadonlyMap<string, WrappedSong>>();
  const stackControl = useRef<HTMLElement>(null);
  const swipe = useRef<{ x: number; y: number; pointer: number }>(undefined);
  const stack = useRef<HTMLDivElement>(null);
  const dismissTimer = useRef(0);
  const entry = entries[index];
  const stacked = kind === "album" || pack;
  const title = kind === "artist" ? "Top artists" : "Top albums";

  useEffect(() => {
    if (kind !== "album") return;
    let live = true;
    void Promise.all(songs.map(async song => {
      const key = spotifySongKey(song.uri);
      const data = key ? await spotifyTrackMetadata(key).catch(ignoreFailure) : undefined;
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
    for (const { image, artistCard } of entries) {
      for (const url of [image, artistCard?.sticker, artistCard?.foil, artistCard?.topSong?.image]) {
        if (url) new Image().src = url;
      }
    }
  }, [pack, entries]);
  useEffect(() => {
    if (opened) focusWithoutScroll(stackControl.current);
  }, [opened]);

  function trackFor(item: WrappedEntry) {
    if (kind === "artist") return songs.find(song => song.uri === item.uri);
    return albums?.get(item.title) ?? songs.find(song => item.image && song.image === item.image);
  }

  function choose(next: number) {
    if (next === index) return;
    const nextEntry = entries[next];
    if (!nextEntry) {
      if (stacked && next === entries.length) onComplete();
      return;
    }
    setFlipped(false);
    setIndex(next);
    const song = trackFor(nextEntry);
    if (song) onPick(song);
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    if (stacked) {
      if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ") || !stack.current) return;
      cancelEvent(event);
      if (!event.repeat) dismissCard(stack.current, 0, -70);
      return;
    }
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: entries.length - 1 }[event.key];
    if (next === undefined) return;
    cancelEvent(event);
    choose(next);
  }

  function moveCard(stage: HTMLDivElement, x: number, y: number) {
    stage.style.setProperty("--card-x", `${x}px`);
    stage.style.setProperty("--card-y", `${y}px`);
    stage.style.setProperty("--card-tilt", `${Math.max(-14, Math.min(14, x / 18))}deg`);
  }

  function dismissCard(stage: HTMLDivElement, x: number, y: number) {
    if (dismissTimer.current || swipe.current) return;
    if (!reduceMotion) {
      const card = stage.getBoundingClientRect();
      const panel = stage.closest(".wrapped-view")?.getBoundingClientRect() ?? card;
      const radius = Math.hypot(card.width, card.height) / 2;
      const centerX = card.left + card.width / 2;
      const centerY = card.top + card.height / 2;
      const across = x > 0 ? panel.right - centerX : centerX - panel.left;
      const down = y > 0 ? panel.bottom - centerY : centerY - panel.top;
      const travel = Math.max(1, Math.min(
        x ? (across + radius) / Math.abs(x) : Infinity,
        y ? (down + radius) / Math.abs(y) : Infinity,
      ));
      delete stage.dataset.dragging;
      stage.dataset.dismissing = "";
      moveCard(stage, x * travel, y * travel);
    }
    dismissTimer.current = window.setTimeout(() => {
      dismissTimer.current = 0;
      delete stage.dataset.dragging;
      delete stage.dataset.dismissing;
      moveCard(stage, 0, 0);
      choose(index + 1);
    }, reduceMotion ? 0 : swipeMs);
  }

  const swipeCard = useLatest(moveDeck);

  function moveDeck(x: number, y: number) {
    if (stacked) {
      if (stack.current) dismissCard(stack.current, x, y);
    } else choose(index + (x < 0 ? 1 : -1));
  }

  useLayoutEffect(() => {
    const surface = stackControl.current;
    if (!surface) return;
    let last = -Infinity;
    let x = 0;
    let y = 0;
    let dismissed = false;
    return watchWrappedWheel(surface, (dx, dy, time) => {
      if (time - last > 180) {
        x = 0;
        y = 0;
        dismissed = false;
      }
      last = time;
      if (dismissed || swipe.current || dismissTimer.current) return;
      x -= dx;
      y -= dy;
      if ((stacked ? Math.hypot(x, y) : Math.abs(x)) < 6) return;
      dismissed = true;
      swipeCard.current(x, y);
    }, !stacked);
  }, [stacked, opened, pack, !!entry]);

  function resetSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = swipe.current;
    if (!start || start.pointer !== event.pointerId) return;
    swipe.current = undefined;
    const stage = event.currentTarget;
    delete stage.dataset.dragging;
    if (stacked) moveCard(stage, 0, 0);
  }

  const gesture = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || (IS_MAC && event.ctrlKey) || !event.isPrimary || dismissTimer.current) return;
      if (event.target instanceof Element && event.target.closest("button")) return;
      swipe.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const start = swipe.current;
      if (!stacked || start?.pointer !== event.pointerId) return;
      event.currentTarget.dataset.dragging = "";
      moveCard(event.currentTarget, event.clientX - start.x, event.clientY - start.y);
    },
    onPointerCancel: resetSwipe,
    onLostPointerCapture: resetSwipe,
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const start = swipe.current;
      if (!start || start.pointer !== event.pointerId) return;
      const x = event.clientX - start.x;
      const y = event.clientY - start.y;
      if (stacked && Math.hypot(x, y) >= 8) {
        swipe.current = undefined;
        dismissCard(event.currentTarget, x, y);
        return;
      }
      resetSwipe(event);
      if (!stacked && Math.abs(x) >= 18 && Math.abs(x) > Math.abs(y)) choose(index + (x < 0 ? 1 : -1));
    },
  };

  if (!entry) return null;
  const track = trackFor(entry);
  const canFlip = kind === "artist" && !!(entry.artistCard || entry.details?.length);
  const stackCards = stacked ? entries.slice(index, index + 4).map((item, depth) => ({ item, depth })).reverse() : [];
  const advance = index === entries.length - 1 ? "continue to the next story" : `reveal the next ${kind}`;
  const stackLabel = `${entry.title}, rank ${entry.rank ?? index + 1}. Swipe, drag, or press Enter to ${advance}.`;
  if (pack && !opened) return <button className="wrapped-pack" type="button" data-opening={opening} aria-disabled={opening}
    aria-label="Open artist card pack" data-art={!!packArt?.wrapper || undefined}
    style={{ ...style, "--pack-open-time": `${packOpenMs}ms`,
      "--pack-wrapper": packArt?.wrapper && `url(${JSON.stringify(packArt.wrapper)})`,
    } as CSSProperties}
    onClick={() => {
      if (opening) return;
      const reveal = () => {
        dismissTimer.current = 0;
        setOpened(true);
        if (track) onPick(track);
      };
      if (reduceMotion) reveal();
      else {
        setOpening(true);
        dismissTimer.current = window.setTimeout(reveal, packOpenMs);
      }
    }}>
    <span className="wrapped-pack-brand">{packArt?.logo
      ? <img src={packArt.logo} alt="" draggable={false} /> : <><MicVocal aria-hidden="true" /> Lyssna Lyrics</>}</span>
    {packArt?.title ? <img className="wrapped-pack-title" src={packArt.title} alt="" draggable={false} />
      : <strong>Top {entries.length}<br />artists</strong>}
    {packArt?.light && <img className="wrapped-pack-light" src={packArt.light} alt="" draggable={false} />}
    <span className="wrapped-pack-label">Open pack</span>
  </button>;

  return <section ref={stackControl} className={`wrapped-deck ${kind}${pack ? " artist-pack" : ""}`} aria-label={stacked ? stackLabel : title}
    tabIndex={stacked ? 0 : undefined} data-playable="" style={style} onKeyDown={keys}>
    {stacked ? <>
      <div className="wrapped-card-stack" ref={stack} style={{ "--stack-swipe-time": `${swipeMs}ms` } as CSSProperties}
        aria-hidden={kind === "album" || undefined} {...gesture}>
        {stackCards.map(({ item, depth }) => <div key={index + depth} aria-hidden={depth > 0 || undefined}
          className="wrapped-stack-card" data-depth={depth}>
          {pack ? <ArtistPackCard entry={item} flipped={depth === 0 && flipped} border={packArt?.border}
            onFlip={depth === 0 && canFlip ? () => setFlipped(value => !value) : undefined} /> : <AlbumArtwork entry={item} />}
        </div>)}
      </div>
      {!pack && <div className="wrapped-album-captions" aria-live="polite">
        {entries.map((album, rank) => <div className="wrapped-album-caption" key={rank} aria-hidden={rank !== index || undefined}>
          <span className="wrapped-deck-place">#{album.rank ?? rank + 1}</span>
          <h2>{album.title}</h2>
          {album.sub && <p>{album.sub}</p>}
          {album.note && <p>{album.note}</p>}
        </div>)}
      </div>}
    </> : <div className="wrapped-deck-swipe" aria-live="polite" {...gesture}>
      <div className="wrapped-deck-card" key={`${entry.title}:${flipped}`} data-flipped={flipped}>
        <div className="wrapped-deck-card-heading">
          <span className="wrapped-deck-place">#{entry.rank ?? index + 1}</span>
          <h2>{entry.title}</h2>
          {entry.sub && <p>{entry.sub}</p>}
        </div>
        {flipped ? <div className="wrapped-deck-back">
          <dl className="wrapped-deck-stats">
            {entry.details?.map(({ label, value }, at) => <div key={`${label}:${at}`}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </div> : <>
          <div className="wrapped-deck-art">
            {entry.image ? <img src={entry.image} alt="" draggable={false} /> : <UserRound aria-hidden="true" />}
          </div>
          {entry.note && <p className="wrapped-deck-note">{entry.note}</p>}
        </>}
      </div>
    </div>}
    {!pack && <div className="wrapped-deck-actions">
      {canFlip && <button type="button" onClick={() => setFlipped(value => !value)}>
        <RotateCw size={15} aria-hidden="true" />{flipped ? "Show portrait" : "Flip for stats"}</button>}
      {track && <button type="button" onClick={() => onPick(track)}>
        <Play size={15} aria-hidden="true" /><span>Play {track.title}</span>
      </button>}
    </div>}
    {!stacked && entries.length > 1 && <nav className="wrapped-deck-nav" aria-label={title}>
      <button type="button" disabled={index === 0} onClick={() => choose(index - 1)} aria-label={`Previous ${kind}`}><ChevronLeft /></button>
      {entries.map((item, at) => <button type="button" key={`${item.title}:${at}`} aria-pressed={at === index}
        aria-label={`${item.rank ?? at + 1}. ${item.title}`} title={item.title} onClick={() => choose(at)}>
        {item.rank ?? at + 1}</button>)}
      <button type="button" disabled={index === entries.length - 1} onClick={() => choose(index + 1)} aria-label={`Next ${kind}`}><ChevronRight /></button>
    </nav>}
  </section>;
}

function ArtistPackCard({ entry, flipped, border, onFlip }: {
  entry: WrappedEntry; flipped: boolean; border?: string; onFlip?: () => void;
}) {
  const frontFlip = useRef<HTMLButtonElement>(null);
  const backFlip = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    focusWithoutScroll((flipped ? backFlip : frontFlip).current);
  }, [flipped]);
  const card = entry.artistCard;
  const top = card?.topSong;
  const front = card?.stats.filter(stat => stat.slot.startsWith("front_"));
  const back = card ? card.stats.filter(stat => stat.slot.startsWith("back_")) : entry.details;
  const palette = (colours?: string[]) => colours && colours.length > 1 ? `linear-gradient(148deg, ${colours.join(", ")})` : colours?.[0];
  const heading = <header><MicVocal size={18} aria-label="Lyssna Lyrics" /><span>#{entry.rank}</span></header>;
  function flipButton(backFace: boolean) {
    if (!onFlip) return;
    const label = backFace ? "Show portrait" : "Show stats";
    return <button type="button" className="wrapped-artist-flip" ref={backFace ? backFlip : frontFlip}
      tabIndex={flipped === backFace ? 0 : -1} aria-label={`${label} for ${entry.title}`} title={label}
      onPointerDown={preventDefault} onClick={event => {
        moveFocus.current = event.detail === 0;
        if (!moveFocus.current) event.currentTarget.blur();
        onFlip();
      }}>
      <RotateCw size={16} aria-hidden="true" />
    </button>;
  }
  return <div className="wrapped-artist-card"
    style={card && {
      "--card-colour": card.colour,
      "--card-palette": palette(card.colours),
      "--card-back-palette": palette(card.backColours),
      "--card-foil": card.foil && `url(${JSON.stringify(card.foil)})`,
    } as CSSProperties}>
    <div className="wrapped-artist-turn" data-flipped={flipped} aria-live="polite">
      <div className="wrapped-artist-face front" aria-hidden={flipped || undefined}>
        {heading}
        {flipButton(false)}
        <div className="wrapped-artist-portrait">
          {entry.image ? <img src={entry.image} alt="" draggable={false} /> : <UserRound aria-hidden="true" />}
          {border && <img className="wrapped-artist-border" src={border} alt="" draggable={false} />}
          {card?.sticker && <img className="wrapped-artist-sticker" src={card.sticker} alt="" draggable={false} />}
        </div>
        <h2>{entry.title}</h2>
        <ArtistCardStats stats={front} />
      </div>
      <div className="wrapped-artist-face back" aria-hidden={!flipped || undefined}>
        {heading}
        {flipButton(true)}
        <h2>{entry.title}</h2>
        <div className="wrapped-artist-details">
          <ArtistCardStats stats={back} />
          {(top || entry.extra) && <div className="wrapped-artist-top-song">
            {(top?.image ?? entry.extra?.image) && <img src={top?.image ?? entry.extra?.image} alt="" draggable={false} />}
            <div><small>{top?.label ?? "Featured track"}</small><strong>{top?.title ?? entry.extra?.title}</strong></div>
          </div>}
          {entry.note && <p>{entry.note}</p>}
        </div>
      </div>
    </div>
  </div>;
}

function ArtistCardStats({ stats }: { stats?: WrappedEntry["details"] }) {
  if (!stats?.length) return null;
  return <dl className="wrapped-deck-stats">
    {stats.map(({ label, value }, index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function AlbumArtwork({ entry }: { entry: WrappedEntry }) {
  return entry.image ? <img src={entry.image} alt="" draggable={false} /> : <Disc3 aria-hidden="true" />;
}
