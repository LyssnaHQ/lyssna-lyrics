import { ignoreFailure } from "./ignore-failure";
import { useInstance } from "./component-refs";
import { cancelEvent, preventDefault, stopPropagation } from "./listen";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { ArrowUpRight, Check, Download, Music2, Play, Plus } from "lucide-react";
import type { Host } from "./host";
import { Spicetify } from "./enhancements/compat";
import type { WrappedLine, WrappedQuiz, WrappedSong, WrappedStory } from "./wrapped-data";
import { isListeningPlaceStory } from "./wrapped-data";
import { isHeading, lineKind, rankedArtistCards, storyLayout, timeMachineHeading, type WrappedCard, type WrappedEntry, type WrappedPick, type WrappedYear } from "./wrapped-layout";
import { createCardRenderer, type CardStyle } from "./wrapped-card";
import { WrappedDeck } from "./wrapped-deck";
import { WrappedPlaceScene, WrappedPlaceTracks } from "./wrapped-place";
import { wrappedPlaylistCover } from "./wrapped-spotify";
import { upperBound } from "./timeline";
import { downloadStoredFile } from "./download";

export const LEAD_MS = 420;

export function StoryContent({
  story,
  playingUri,
  layout,
  renderFeature,
  countFinished,
  onCountFinished,
  reduceMotion,
  summary,
  genreBars,
  playlistCovers,
  playlistSave,
  placeScene,
  onOpenPlaylist,
  answered,
  onAnswer,
  onPlay,
  onPick,
  onAdvance,
}: {
  story: WrappedStory;
  playingUri?: string;
  layout: ReturnType<typeof storyLayout>;
  renderFeature: (feature: NonNullable<ReturnType<typeof storyLayout>["feature"]>) => ReactNode;
  countFinished: boolean;
  onCountFinished?: () => void;
  reduceMotion: boolean;
  summary: SummaryContext;
  genreBars: RefObject<HTMLSpanElement | null>;
  playlistCovers?: ReadonlyMap<string, { uri: string; image?: string }>;
  playlistSave?: ReactNode;
  placeScene?: { panorama?: string; background?: ReactNode; onCenterTrack(entry?: WrappedEntry, manual?: boolean): void };
  onOpenPlaylist(uri: string): void;
  answered: number | null;
  onAnswer: (choice: number) => void;
  onPlay: (uri: string) => void;
  onPick: (song: WrappedSong) => void;
  onAdvance: () => void;
}) {
  const {
    hero,
    playlists: playlistRanking,
    lines,
    pictures,
    songs,
    entries,
    facts,
    years,
    cards,
    picks,
    deck,
    packSongs,
    packArt,
    feature,
    dense,
    spotlight,
  } = layout;
  const media =
    pictures.length > 0 ||
    songs.length > 0 ||
    entries.length > 0 ||
    years.length > 0 ||
    !!feature;
  const hasRank = entries.some(entry => entry.rank !== undefined && !!entry.eyebrow);
  const hasPlayable = entries.some(item => item.uri ?? item.extra?.uri);
  const albumRanking = /^top-albums(?:-|$)/i.test(story.id) &&
    entries.length > 0 && entries.every(entry => entry.rank !== undefined && !entry.eyebrow);
  const sceneTracks = story.scene?.tracks;
  const placeTracks = !isListeningPlaceStory(story) ? [] :
    entries.length && !sceneTracks?.length ? entries.slice(0, 2) :
    (sceneTracks?.length ? sceneTracks : songs).slice(0, 2).map(song => ({
      title: song.title, sub: song.artists, image: song.image, uri: song.uri,
    }));
  const deckSongs = useMemo(() => deck && story.audio ? [...story.songs, story.audio] : story.songs, [deck, story]);
  const [yearIndex, setYearIndex] = useState(0);
  let order = 0;
  const enter = () => ({ "--enter": order++ }) as CSSProperties;
  if (placeScene) return <WrappedPlaceScene story={story} entries={placeTracks} playingUri={playingUri} {...placeScene} />;
  if (cards.length)
    return (
      <article
        className="wrapped-story cards"
        aria-label={story.label || undefined}
      >
        <SummaryCards
          cards={cards}
          background={story.background ?? "#121212"}
          accent={story.accent ?? "#cded74"}
          summary={summary}
        />
      </article>
    );
  return (
    <article
      className={[
        "wrapped-story",
        /^listening-age(?:-|$)/i.test(story.id) && !!story.quiz && "listening-age-story",
        albumRanking && "album-ranking-story",
        (deck === "album" || !!packSongs) && "stack-story",
        media && "with-media",
        dense && "dense",
        spotlight && "spotlight",
        !media && lines.length > 14 && "long",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label={story.label || undefined}
    >
      <div className="wrapped-words">
        {hero && (
          <div className="wrapped-hero" style={enter()}>
            <CountUp value={hero.value} delay={LEAD_MS} reduceMotion={reduceMotion} tiers={story.tiers} palette={summary.palette}
              finished={countFinished} onComplete={onCountFinished} />
            {hero.label && <span>{hero.label}</span>}
          </div>
        )}
        {lines.map((line) => (
          <TextLine
            key={line.text}
            line={years.length ? { ...line, text: timeMachineHeading(line.text, yearIndex) } : line}
            style={enter()}
            words={spotlight}
            song={story.audio}
          />
        ))}
        {playlistSave && <div className="wrapped-playlist" style={enter()}>{playlistSave}</div>}
        {picks.length > 0 && (
          <Picks
            picks={picks}
            playingUri={playingUri}
            genreBars={genreBars}
            enter={enter}
            onPick={onPick}
          />
        )}
        {facts.length > 0 && (
          <dl className="wrapped-facts">
            {facts.map((fact) => (
              <div key={fact.label} style={enter()}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {story.quiz && (
          <QuizCard
            quiz={story.quiz}
            answered={answered}
            onAnswer={onAnswer}
            enter={enter}
            reduceMotion={reduceMotion}
          />
        )}
      </div>
      {media && (
        <div className="wrapped-media">
          {feature && renderFeature(feature)}
          {years.length > 0 && <YearTimeline years={years} shown={yearIndex} onSelect={setYearIndex} style={enter()} onPick={onPick} />}
          {deck && <WrappedDeck kind={deck} entries={entries} songs={packSongs ?? deckSongs} pack={!!packSongs} packArt={packArt}
            style={enter()} onPick={onPick} onComplete={onAdvance} reduceMotion={reduceMotion} />}
          {placeTracks.length > 0 && <WrappedPlaceTracks entries={placeTracks} playingUri={playingUri} onPlay={onPlay} style={enter()} />}
          {!placeTracks.length && !deck && entries.length > 0 && (
            <ol className={albumRanking ? "wrapped-entries wrapped-album-ranking" : "wrapped-entries"}
              style={albumRanking ? { "--album-rows": Math.max(1, entries.length - 1) } as CSSProperties : undefined}>
              {entries.map((entry, at) => {
                const uri = entry.uri ?? entry.extra?.uri;
                const playlist = playlistCovers?.get(entry.title);
                const playlistTarget = playlistRanking && entry.uri?.startsWith("spotify:playlist:") ? entry.uri : playlist?.uri;
                const image = entry.image ?? playlist?.image;
                const action = playlistTarget ? () => onOpenPlaylist(playlistTarget) : uri ? () => onPlay(uri) : undefined;
                const label = playlistTarget ? `Open playlist ${entry.title}` : uri ? `Play ${entry.extra?.title ?? entry.title}` : undefined;
                return (
                <li
                  key={`${entry.title}:${at}`}
                  style={enter()}
                  className={
                    // Playable entries follow the player, while rankings mark first place.
                    (
                      hasPlayable
                        ? uri === playingUri
                        : !albumRanking && (hasRank ? entry.rank === 1 : !!entry.eyebrow && at === entries.length - 1)
                    )
                      ? "now"
                      : undefined
                  }
                  onClick={action ? event => { stopPropagation(event); action(); } : undefined}
                  data-featured={albumRanking && at === 0 && entry.rank === 1 ? "" : undefined}
                  data-playable={action ? "" : undefined}
                  tabIndex={action ? 0 : undefined}
                  role={action ? "button" : undefined}
                  aria-label={label}
                  aria-current={uri && uri === playingUri ? "true" : undefined}
                  onKeyDown={action ? event => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    cancelEvent(event);
                    action();
                  } : undefined}
                  title={label}
                >
                  {(albumRanking || playlistRanking || entries.length > 2) && !entry.eyebrow && (
                    <span className="wrapped-rank">
                      <b>{entry.rank ?? at + 1}</b>
                      {playlistTarget ? <ArrowUpRight aria-hidden /> : <Play aria-hidden />}
                    </span>
                  )}
                  {!image && albumRanking && <span className="wrapped-album-placeholder" aria-hidden="true"><Music2 size={23} /></span>}
                  {image && (
                    <img
                      src={image}
                      alt=""
                      draggable={false}
                    />
                  )}
                  <div>
                    {entry.eyebrow && <small>{entry.eyebrow}</small>}
                    <strong>{entry.title}</strong>
                    {entry.sub && <span className={albumRanking ? "wrapped-album-credit" : undefined}>{entry.sub}</span>}
                    {entry.note && <p>{entry.note}</p>}
                    {entry.extra && (
                      <em>
                        <img src={entry.extra.image} alt="" draggable={false} />
                        {entry.extra.title}
                      </em>
                    )}
                  </div>
                </li>
                );
              })}
            </ol>
          )}
          {pictures.length > 0 && (
            <div className="wrapped-pictures" style={enter()}>
              {pictures.map((picture) => (
                <figure key={picture.url}>
                  <img
                    src={picture.url}
                    alt={picture.alt ?? ""}
                    draggable={false}
                  />
                  {picture.alt && <figcaption>{picture.alt}</figcaption>}
                </figure>
              ))}
            </div>
          )}
          {!placeTracks.length && songs.length > 0 && (
            <ol
              className={`wrapped-songs ${songs.length > 5 ? "grid" : "ranked"}`}
              style={enter()}
            >
              {songs.map((song, at) => (
                <li key={song.uri}>
                  <button
                    className={song.uri === playingUri ? "playing" : ""}
                    aria-label={`Play ${song.title} by ${song.artists}`}
                    onClick={() => onPlay(song.uri)}
                  >
                    {songs.length > 1 && songs.length <= 5 && (
                      <span className="wrapped-rank">{at + 1}</span>
                    )}
                    <span className="wrapped-song-art">
                      {song.image && (
                        <img src={song.image} alt="" draggable={false} />
                      )}
                      <Play size={20} fill="currentColor" />
                    </span>
                    <span className="wrapped-song-text">
                      <strong>{song.title}</strong>
                      <small>{song.artists}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </article>
  );
}

function TextLine({
  line,
  style,
  words,
  song,
}: {
  line: WrappedLine;
  style?: CSSProperties;
  words?: boolean;
  song?: WrappedSong;
}) {
  const by = song && line.text.startsWith(`${song.title} by `);
  if (by)
    return (
      <p
        className="wrapped-line song-line"
        style={{
          ...style,
          ...(line.boxed ? { "--wrapped-box": line.boxed } : {}),
        }}
      >
        <span>{song.title}</span>
        <small>{line.text.slice(song.title.length + 1)}</small>
      </p>
    );
  const tokens = words ? line.text.split(" ") : [];
  const wordStep = Math.min(90, 550 / Math.max(1, tokens.length - 1));
  return (
    <p
      className={`wrapped-line ${lineKind(line.size)} ${line.boxed ? "boxed" : ""} ${line.byline ? "byline" : ""}`}
      style={{
        ...style,
        ...(line.boxed ? { "--wrapped-box": line.boxed } : {}),
      }}
    >
      {words ? (
        <span className="wrapped-words-in" style={{ "--word-step": `${wordStep}ms` } as CSSProperties}>
          {tokens.map((word, at) => (
            <span
              key={at}
              className="wrapped-word"
              style={{ "--word": at } as CSSProperties}
            >
              {word}{" "}
            </span>
          ))}
        </span>
      ) : (
        <span>{line.text}</span>
      )}
    </p>
  );
}

function QuizCard({
  quiz,
  answered,
  onAnswer,
  enter,
  reduceMotion,
}: {
  quiz: WrappedQuiz;
  answered: number | null;
  onAnswer: (choice: number) => void;
  enter: () => CSSProperties;
  reduceMotion: boolean;
}) {
  const done = answered != null;
  const right = done && quiz.answer != null && answered === quiz.answer;
  const verdict =
    !done || quiz.answer == null ? [] : right ? quiz.right : quiz.wrong;
  const number = done ? quiz.after : quiz.before;
  return (
    <div className={`wrapped-quiz ${done ? "done" : ""}`}>
      {number != null && (
        <div className="wrapped-hero" style={enter()}>
          {done && quiz.before != null ? <CountUp value={number} from={quiz.before} reduceMotion={reduceMotion} />
            : <strong>{number.toLocaleString()}</strong>}
        </div>
      )}
      <div className="wrapped-choices" role="group" style={enter()}>
        {quiz.choices.map((choice, at) => {
          const state = !done
            ? ""
            : at === quiz.answer
              ? "correct"
              : at === answered
                ? "missed"
                : "other";
          return (
            <button
              key={choice.text}
              className={`wrapped-choice ${state} ${at === answered ? "picked" : ""}`}
              disabled={done}
              onClick={() => onAnswer(at)}
            >
              {choice.image && <img src={choice.image} alt="" />}
              <span>
                <strong>{choice.text}</strong>
                {choice.detail && <small>{choice.detail}</small>}
              </span>
              {state === "correct" && <Check size={22} strokeWidth={3} />}
            </button>
          );
        })}
      </div>
      {done && (
        <div className="wrapped-reveal">
          {verdict.map((line) => (
            <TextLine
              key={line.text}
              line={{ ...line, size: 2 }}
              style={{ "--enter": 0 } as CSSProperties}
            />
          ))}
          {quiz.reveal.map((line, at) => (
            <TextLine
              key={line.text}
              line={line}
              style={{ "--enter": at + 2 } as CSSProperties}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Names to tap, each playing its own songs from where its clip starts. */
function Picks({
  picks,
  playingUri,
  genreBars,
  enter,
  onPick,
}: {
  picks: WrappedPick[];
  playingUri?: string;
  genreBars: RefObject<HTMLSpanElement | null>;
  enter: () => CSSProperties;
  onPick: (song: WrappedSong) => void;
}) {
  const playing = picks.findIndex((pick) =>
    pick.songs.some((song) => song.uri === playingUri),
  );
  const [chosen, setChosen] = useState<number | null>(null);
  const turns = useInstance(Map<number, number>);
  const shown = chosen ?? playing;
  // Every tap plays something new: the genre's next song, never the one
  // already playing.
  const choose = (at: number) => {
    const songs = picks[at].songs;
    if (!songs.length) return;
    let turn = turns.get(at) ?? 0;
    if (songs[turn % songs.length].uri === playingUri) turn++;
    const song = songs[turn % songs.length];
    turns.set(at, turn + 1);
    setChosen(at);
    onPick(song);
  };
  return (
    <div className="wrapped-picks" role="group">
      {picks.map((pick, at) => (
        <button
          key={pick.label}
          className={`wrapped-pick ${at === shown ? "now" : ""}`}
          aria-pressed={at === shown}
          title={`Play ${pick.label}`}
          style={enter()}
          onClick={() => choose(at)}
        >
          {at === shown ? (
            <span ref={genreBars} className="wrapped-genre-bars" aria-hidden="true">
              <i /><i /><i /><i /><i />
            </span>
          ) : (
            <Play aria-hidden />
          )}
          <span>{pick.label}</span>
        </button>
      ))}
      <small className="wrapped-picks-hint" style={enter()}>
        Tap a genre to hear it
      </small>
    </div>
  );
}

export function SaveButton({ save, host, suspended, showCover = false }: {
  save: NonNullable<WrappedStory["save"]>; host: Host; suspended: boolean; showCover?: boolean;
}) {
  const library = host.spotifyLibrary;
  const isTrack = save.uri.startsWith("spotify:track:");
  const playlistApi = Spicetify.Platform?.PlaylistAPI;
  const rootlist = Spicetify.Platform?.RootlistAPI;
  const canSave = !!library || (!isTrack && typeof rootlist?.add === "function");
  const [playlist, setPlaylist] = useState<{ name?: string; image?: string; saved: boolean }>();
  const [cover, setCover] = useState<string>();
  const [failedCovers, setFailedCovers] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  useEffect(() => {
    if ((!canSave && !showCover) || suspended || writing.current) return;
    let current = true;
    setPlaylist(undefined);
    void (async () => {
      const metadata = isTrack ? undefined : await playlistApi?.getMetadata?.(save.uri).catch(ignoreFailure);
      const saved = metadata?.isSaved ?? (await (isTrack
        ? library?.contains(save.uri)
        : rootlist?.contains?.([save.uri]))?.catch(() => []))?.[0] === true;
      if (current && !writing.current) setPlaylist({ name: metadata?.name?.trim() || save.name, image: metadata?.images?.[0]?.url, saved });
    })();
    return () => { current = false; };
  }, [library, playlistApi, rootlist, canSave, save.uri, save.name, suspended, isTrack, showCover]);
  useEffect(() => {
    if (!showCover || suspended || !playlist) return;
    let live = true;
    void wrappedPlaylistCover(save.uri, host, failedCovers, playlist.image).then(image => {
      if (live) setCover(image);
    }).catch(ignoreFailure);
    return () => { live = false; };
  }, [failedCovers, host, showCover, save.uri, suspended, playlist]);
  const saved = playlist?.saved;
  const name = playlist?.name ?? save.name;
  const label = !playlist ? (isTrack ? "Checking Liked Songs…" : "Checking playlist…") : saved ? name ? `${name} is in Your Library` : save.done
    : name ? `Add ${name} to Your Library` : save.label;
  const button = canSave && <button type="button" className={"wrapped-save" + (saved ? " done" : "")} disabled={!playlist || saved || saving}
    aria-busy={!playlist || saving} title={label}
    onClick={async () => {
      if (writing.current) return;
      writing.current = true;
      setSaving(true);
      try {
        if (!isTrack && rootlist?.add) await rootlist.add([save.uri], { before: "start" });
        else if (library) await library.add({ uris: [save.uri] });
        if (!isTrack) {
          // RootlistAPI.add can resolve even when Spotify rejects the operation.
          const membership = await rootlist?.contains?.([save.uri]).catch(ignoreFailure);
          const inLibrary = membership?.[0] ?? (await playlistApi?.getMetadata?.(save.uri))?.isSaved;
          if (!inLibrary) throw new Error("Spotify did not save the playlist.");
        }
        setPlaylist({ ...playlist, name, saved: true });
      }
      catch { host.notifyError(isTrack ? "Spotify couldn’t save this song." : "Spotify couldn’t save this playlist."); }
      finally { writing.current = false; setSaving(false); }
    }}>
    {saved ? <Check aria-hidden /> : <Plus aria-hidden />}
    <span>{showCover && playlist ? saved ? save.done : save.label : label}</span>
  </button>;
  if (!showCover) return button;
  return <>
    <a className="wrapped-playlist-cover" href={`https://open.spotify.com/playlist/${save.uri.split(":").at(-1)}`}
      target="_blank" rel="noopener noreferrer" aria-label={`Open ${name ?? "Your Top Songs"} in Spotify`}>
      {cover && !failedCovers.includes(cover)
        ? <img src={cover} alt="" draggable={false} onError={() => setFailedCovers(previous => [...previous, cover])} />
        : <Music2 size={38} aria-hidden="true" />}
    </a>
    <strong>{name ?? "Your Top Songs"}</strong>
    {button}
  </>;
}

/** One year at a time, picked by the listener. */
function YearTimeline({
  years,
  shown,
  onSelect,
  style,
  onPick,
}: {
  years: WrappedYear[];
  shown: number;
  onSelect: (index: number) => void;
  style: CSSProperties;
  onPick: (song: WrappedSong) => void;
}) {
  const year = years[shown];
  return (
    <div className="wrapped-years" style={style}>
      <div key={year.year} className="wrapped-year">
        <strong>{year.year}</strong>
        {(year.image || year.song) && (
          <div className="wrapped-year-song">
            {year.image && <img src={year.image} alt="" draggable={false} />}
            {year.song && (
              <span>
                <b>{year.song.title}</b>
                <small>{year.song.artists}</small>
              </span>
            )}
          </div>
        )}
        {year.text && <p>{year.text}</p>}
      </div>
      <div className="wrapped-year-picker" role="tablist" aria-label="Listening years">
        {years.map((item, at) => (
          <button
            key={item.year}
            role="tab"
            aria-selected={at === shown}
            className={at === shown ? "now" : at < shown ? "seen" : ""}
            onClick={() => {
              onSelect(at);
              if (item.song) onPick(item.song);
            }}
          >
            {item.year}
          </button>
        ))}
      </div>
    </div>
  );
}

type SummaryContext = {
  /** Every name in the Wrapped with its picture. */
  art: Map<string, string>;
  artists: string[];
  palette: string[];
  age?: number;
};

export function summaryContext(stories: WrappedStory[]): SummaryContext {
  const art = new Map<string, string>();
  const palette = new Set<string>();
  let artists: string[] = [];
  let age: number | undefined;
  function addSong(song?: WrappedSong) {
    if (song?.image && !art.has(song.title)) art.set(song.title, song.image);
  }
  for (const story of stories) {
    if (story.accent) palette.add(story.accent);
    if (age === undefined && story.quiz?.after != null) age = story.quiz.after;
    const ranked = rankedArtistCards(story);
    if (ranked.length > artists.length) artists = ranked.map(card => card.name);
    for (const picture of story.pictures)
      if (picture.alt && !art.has(picture.alt))
        art.set(picture.alt, picture.url);
    addSong(story.audio);
    for (const song of story.songs) addSong(song);
  }
  return { art, artists, palette: [...palette], age };
}

type StoryDownloadProps = {
  story: WrappedStory;
  layout: ReturnType<typeof storyLayout>;
  playlistCovers?: ReadonlyMap<string, { uri: string; image?: string }>;
  summary: SummaryContext;
  answer: number | null;
};

function storyCard({ story, layout, playlistCovers, summary, answer }: StoryDownloadProps) {
  if (layout.cards.length || (story.quiz && answer === null)) return null;
  const heading = layout.lines.find(isHeading);
  const { hero, playlists } = layout;
  const isMinutes = /^minutes-listened(?:-|$)/i.test(story.id);
  const ranked = playlists || layout.entries.length > 0;
  const entries = ranked ? layout.entries : layout.songs;
  const quizAge = story.quiz?.after;
  const sections: WrappedCard["sections"] = [];
  let title = heading?.text ?? story.label;
  let caption: string | undefined;
  if (entries.length >= 2 || (playlists && entries.length)) {
    sections.push({ label: isListeningPlaceStory(story) ? "Songs from your listening place" : "Your ranking",
      values: entries.slice(0, 5).map(entry => ({ text: entry.title, big: false })) });
  } else if (layout.picks.length) {
    sections.push({ label: "Top genres", values: layout.picks.slice(0, 5).map(pick => ({ text: pick.label, big: false })) });
  } else if (isMinutes && hero) {
    title = "Minutes listened";
    sections.push({ label: "Your total", values: [{ text: hero.value.toLocaleString(), big: true }] });
    caption = layout.lines.find(line => !isHeading(line))?.text;
  } else if (quizAge !== undefined) {
    title = "Your listening age";
    sections.push({ label: "Listening age", values: [{ text: String(quizAge), big: true }] });
    caption = story.quiz?.reveal.at(-1)?.text;
  } else if (layout.feature?.image && heading) {
    const supporting = layout.lines.filter(line => line !== heading && line.text.length <= 160).slice(0, 2);
    sections.push({ label: story.audio && layout.feature.uri === story.audio.uri ? "Track" : "Your Wrapped",
      values: supporting.map(line => ({ text: line.text, big: false })) });
  } else return null;
  if (!title) return null;
  const artwork: string[] = [];
  for (const entry of entries) {
    const image = entry.image ?? (ranked ? playlistCovers?.get(entry.title)?.image : undefined);
    if (image) artwork.push(image);
    if (artwork.length === 3) break;
  }
  if (!artwork.length && layout.feature?.image) artwork.push(layout.feature.image);
  const card = { title, sections, caption };
  const style: CardStyle = { art: artwork, shape: artwork.length > 1 ? "collage" : "square", palette: summary.palette,
    background: story.background ?? "#15131f", accent: story.accent ?? "#cded74" };

  return { card, style };
}

export function StoryDownload(props: StoryDownloadProps) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const prepared = useRef<{ key: string; renderer: ReturnType<typeof createCardRenderer> }>(undefined);
  const { story, layout, playlistCovers, summary, answer } = props;
  const result = useMemo(() => storyCard(props), [story, layout, playlistCovers, summary, answer]);
  if (!result) return null;
  const { card, style } = result;

  function prepareCard() {
    const key = JSON.stringify([card, style]);
    if (prepared.current?.key !== key) prepared.current = { key, renderer: createCardRenderer(card, style, 0, true) };
    return prepared.current.renderer.exportPng();
  }

  const warm = () => { void prepareCard().catch(ignoreFailure); };
  return <button type="button" className="wrapped-story-download" disabled={busy} onPointerEnter={warm} onFocus={warm} onClick={async () => {
    setBusy(true);
    setFailed(false);
    try {
      downloadStoredFile(await prepareCard(), card.title, "png");
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }}>
    <Download size={16} aria-hidden="true" />{busy ? "Preparing card…" : failed ? "Retry download" : "Download story"}
  </button>;
}

/** The summary as portrait cards to save and share. */
function SummaryCards({
  cards,
  background,
  accent,
  summary,
}: {
  cards: WrappedCard[];
  background: string;
  accent: string;
  summary: SummaryContext;
}) {
  const others = summary.palette.filter((colour) => colour !== accent);
  return (
    <div className="wrapped-cards" data-playable="" tabIndex={0} aria-label="Downloadable recap cards"
      onKeyDown={event => {
        const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (!direction || event.currentTarget.scrollWidth <= event.currentTarget.clientWidth) return;
        stopPropagation(event);
        preventDefault(event);
        event.currentTarget.scrollBy({ left: direction * event.currentTarget.clientWidth, behavior: "smooth" });
      }}>
      {cards.map((card, at) => {
        const named = card.sections.flatMap((section) => {
          const url =
            section.values[0] && summary.art.get(section.values[0].text);
          return section.values.length <= 2 && url ? [url] : [];
        });
        const filled = {
          ...card,
          sections: card.sections.map((section) =>
            !section.values.length && /age/i.test(section.label) && summary.age
              ? {
                  ...section,
                  values: [{ text: String(summary.age), big: true }],
                }
              : section,
          ),
        };
        const collage = named.length >= 2;
        return (
          <SummaryCard
            key={card.title}
            card={filled}
            seed={at}
            cardStyle={{
              background,
              accent: at === 0 ? accent : (others[at - 1] ?? accent),
              palette: summary.palette,
              art: collage ? named : card.image ? [card.image] : [],
              shape: collage ? "collage" : at === 0 ? "square" : "circle",
            }}
            style={{ "--enter": at } as CSSProperties}
          />
        );
      })}
    </div>
  );
}

function SummaryCard({
  card,
  seed,
  cardStyle,
  style,
}: {
  card: WrappedCard;
  seed: number;
  cardStyle: CardStyle;
  style: CSSProperties;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const [saved, setSaved] = useState("");
  const key = JSON.stringify([seed, card, cardStyle]);
  const unavailable = failed === key;
  const renderer = useMemo(() => createCardRenderer(card, cardStyle, seed), [key]);
  useLayoutEffect(() => {
    if (!canvas.current) return;
    try { return renderer.preview(canvas.current); }
    catch { setFailed(key); }
  }, [renderer, key]);
  const save = async () => {
    setBusy(true);
    setSaved("");
    try {
      downloadStoredFile(await renderer.exportPng(), card.title, "png");
      setSaved("Download started");
    } catch { setSaved("Retry download"); }
    finally { setBusy(false); }
  };
  return (
    <figure className="wrapped-card" style={style}>
      {unavailable ? <span className="wrapped-card-wait">Couldn’t draw this card.</span>
        : <canvas ref={canvas} role="img" aria-label={card.title} />}
      <figcaption>
        <button type="button" disabled={busy || unavailable} onClick={save}>
          <Download size={16} />
          {busy ? "Preparing card…" : saved || "Download card"}
        </button>
      </figcaption>
    </figure>
  );
}

const minuteMilestones = [500, 2_000, 10_000, 50_000, 100_000];

function countTimeline(from: number, value: number, showMilestones: boolean) {
  const targets = showMilestones
    ? minuteMilestones.filter(minutes => minutes > from && minutes < value) : [];
  targets.push(value);
  const countMs = showMilestones ? 720 : 1400;
  const stepMs = countMs + (showMilestones ? 500 : 0);
  const duration = stepMs * (targets.length - 1) + countMs;
  const round = showMilestones ? Math.floor : Math.round;

  function at(time: number) {
    const step = Math.min(Math.floor(time / stepMs), targets.length - 1);
    const fraction = Math.min((time - step * stepMs) / countMs, 1);
    const startValue = targets[step - 1] ?? from;
    const ease = showMilestones ? fraction ** 2 * (3 - 2 * fraction) : 1 - (1 - fraction) ** 3;
    return round(startValue + (targets[step] - startValue) * ease);
  }

  return { duration, at };
}

function CountUp({
  value,
  from = 0,
  delay = 0,
  reduceMotion,
  tiers = [],
  palette = [],
  finished = false,
  onComplete,
}: {
  value: number;
  from?: number;
  delay?: number;
  reduceMotion: boolean;
  tiers?: WrappedLine[];
  palette?: string[];
  finished?: boolean;
  onComplete?: () => void;
}) {
  const showMilestones = tiers.length > 0;
  const { duration, at } = useMemo(() => countTimeline(from, value, showMilestones), [from, value, showMilestones]);
  const [count, setCount] = useState(() => at(0));
  useEffect(() => {
    if (reduceMotion || finished) return;
    let frame = 0;
    let start = 0;
    let previous: number | undefined;
    const tick = (now: number) => {
      start ||= now + delay;
      const elapsed = Math.min(Math.max(now - start, 0), duration);
      // Keep the original frame clock through pauses and rounded repeats.
      const next = at(elapsed);
      if (!Object.is(previous, next)) {
        previous = next;
        setCount(next);
      }
      if (elapsed < duration) frame = requestAnimationFrame(tick);
      else onComplete?.();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [at, delay, reduceMotion, duration, finished, onComplete]);
  const shown = reduceMotion || finished ? at(duration) : count;
  const tierIndex = showMilestones ? Math.min(tiers.length - 1, upperBound(minuteMilestones, shown)) : -1;
  const tier = tiers[tierIndex];
  const colour = tier?.colour ?? palette[tierIndex % palette.length] ?? "var(--wrapped-accent)";
  return <strong className="wrapped-count" style={tiers.length ? { "--tier-colour": colour } as CSSProperties : undefined}>
    {!!tiers.length && <span className="wrapped-count-cheer">
      {tier && <span key={tierIndex} className="wrapped-tier">{tier.text}</span>}
    </span>}
    {shown.toLocaleString()}
  </strong>;
}
