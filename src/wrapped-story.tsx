import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AudioLines, Check, Download, LoaderCircle, Play, Plus } from "lucide-react";
import type { Host } from "./host";
import type { WrappedLine, WrappedQuiz, WrappedSong, WrappedStory } from "./wrapped-data";
import { wrappedHero as storyHero } from "./wrapped-data";
import { lineKind, storyLayout, type WrappedCard, type WrappedPick, type WrappedYear } from "./wrapped-layout";
import { drawCard, type CardStyle } from "./wrapped-card";
import { downloadStoredFile } from "./creator/recording-export";

export const LEAD_MS = 900;

export function StoryContent({
  story,
  playingUri,
  layout,
  renderFeature,
  reduceMotion,
  summary,
  answered,
  onAnswer,
  onPlay,
  onPick,
}: {
  story: WrappedStory;
  playingUri?: string;
  layout: ReturnType<typeof storyLayout>;
  renderFeature: (feature: NonNullable<ReturnType<typeof storyLayout>["feature"]>) => ReactNode;
  reduceMotion: boolean;
  summary: SummaryContext;
  answered: number | null;
  onAnswer: (choice: number) => void;
  onPlay: (uri: string) => void;
  onPick: (song: WrappedSong) => void;
}) {
  const hero = storyHero(story);
  const {
    lines,
    pictures,
    songs,
    entries,
    facts,
    years,
    cards,
    picks,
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
  let order = 0;
  const enter = () => ({ "--enter": order++ }) as CSSProperties;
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
            <strong>
              <CountUp value={hero.value} delay={LEAD_MS} reduceMotion={reduceMotion} />
            </strong>
            {hero.label && <span>{hero.label}</span>}
            {story.tiers && story.tiers.length > 0 && (
              <Tiers tiers={story.tiers} reduceMotion={reduceMotion} />
            )}
          </div>
        )}
        {lines.map((line) => (
          <TextLine
            key={line.text}
            line={line}
            style={enter()}
            words={spotlight}
            song={story.audio}
          />
        ))}
        {picks.length > 0 && (
          <Picks
            picks={picks}
            playingUri={playingUri}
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
          {years.length > 0 && <YearTimeline years={years} style={enter()} />}
          {entries.length > 0 && (
            <ol className="wrapped-entries">
              {entries.map((entry, at) => {
                const uri = entry.uri ?? entry.extra?.uri;
                return (
                <li
                  key={`${entry.title}:${at}`}
                  style={enter()}
                  className={
                    // A song list marks what is playing; Spotify's labelled
                    // lists build up to their last entry.
                    (
                      entries.some((item) => item.uri ?? item.extra?.uri)
                        ? (entry.uri ?? entry.extra?.uri) === playingUri
                        : !!entry.eyebrow && at === entries.length - 1
                    )
                      ? "now"
                      : undefined
                  }
                  onClick={
                    (entry.uri ?? entry.extra?.uri)
                      ? (event) => {
                          event.stopPropagation();
                          if (uri) onPlay(uri);
                        }
                      : undefined
                  }
                  onPointerDown={
                    (entry.uri ?? entry.extra?.uri)
                      ? (event) => event.stopPropagation()
                      : undefined
                  }
                  data-playable={uri ? "" : undefined}
                  tabIndex={uri ? 0 : undefined}
                  aria-label={uri ? `Play ${entry.extra?.title ?? entry.title}` : undefined}
                  onKeyDown={uri ? event => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    event.stopPropagation();
                    onPlay(uri);
                  } : undefined}
                  title={
                    (entry.uri ?? entry.extra?.uri)
                      ? `Play ${entry.extra?.title ?? entry.title}`
                      : undefined
                  }
                >
                  {entries.length > 2 && !entry.eyebrow && (
                    <span className="wrapped-rank">
                      <b>{at + 1}</b>
                      <Play aria-hidden />
                    </span>
                  )}
                  {entry.image && (
                    <img
                      src={entry.image}
                      alt=""
                      draggable={false}
                    />
                  )}
                  <div>
                    {entry.eyebrow && <small>{entry.eyebrow}</small>}
                    <strong>{entry.title}</strong>
                    {entry.sub && <span>{entry.sub}</span>}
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
          {songs.length > 0 && (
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
  return (
    <p
      className={`wrapped-line ${lineKind(line.size)} ${line.boxed ? "boxed" : ""} ${line.byline ? "byline" : ""}`}
      style={{
        ...style,
        ...(line.boxed ? { "--wrapped-box": line.boxed } : {}),
      }}
    >
      {words ? (
        <span className="wrapped-words-in">
          {line.text.split(" ").map((word, at) => (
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
          <strong key={done ? "after" : "before"}>
            {done && quiz.before != null ? (
              <CountUp value={number} from={quiz.before} reduceMotion={reduceMotion} />
            ) : (
              number.toLocaleString()
            )}
          </strong>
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
  enter,
  onPick,
}: {
  picks: WrappedPick[];
  playingUri?: string;
  enter: () => CSSProperties;
  onPick: (song: WrappedSong) => void;
}) {
  const playing = picks.findIndex((pick) =>
    pick.songs.some((song) => song.uri === playingUri),
  );
  const [chosen, setChosen] = useState<number | null>(null);
  const turns = useRef(new Map<number, number>());
  const shown = chosen ?? playing;
  // Every tap plays something new: the genre's next song, never the one
  // already playing.
  const choose = (at: number) => {
    const songs = picks[at].songs;
    if (!songs.length) return;
    let turn = turns.current.get(at) ?? 0;
    if (songs[turn % songs.length].uri === playingUri) turn++;
    const song = songs[turn % songs.length];
    turns.current.set(at, turn + 1);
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
            <AudioLines aria-hidden />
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

export function SaveButton({ save, host }: { save: NonNullable<WrappedStory["save"]>; host: Host }) {
  const library = host.spotifyLibrary;
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let current = true;
    void library?.contains(save.uri).then(([present]) => { if (current) setSaved(!!present); }).catch(() => {});
    return () => { current = false; };
  }, [library, save.uri]);
  if (!library) return null;
  return <button type="button" className={"wrapped-save" + (saved ? " done" : "")} disabled={saved || saving}
    onClick={async () => {
      setSaving(true);
      try { await library.add({ uris: [save.uri] }); setSaved(true); }
      catch { host.notifyError("Spotify couldn’t save this playlist."); }
      finally { setSaving(false); }
    }}>
    {saved ? <Check aria-hidden /> : <Plus aria-hidden />}
    {saved ? save.done : save.label}
  </button>;
}

/** One year at a time, picked by the listener. */
function YearTimeline({
  years,
  style,
}: {
  years: WrappedYear[];
  style: CSSProperties;
}) {
  const [shown, setShown] = useState(0);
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
      <div className="wrapped-year-picker" role="tablist">
        {years.map((item, at) => (
          <button
            key={item.year}
            role="tab"
            aria-selected={at === shown}
            className={at === shown ? "now" : at < shown ? "seen" : ""}
            onClick={() => setShown(at)}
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
  palette: string[];
  age?: number;
};

export function summaryContext(stories: WrappedStory[]): SummaryContext {
  const art = new Map<string, string>();
  for (const story of stories) {
    for (const picture of story.pictures)
      if (picture.alt && !art.has(picture.alt))
        art.set(picture.alt, picture.url);
    for (const song of [story.audio, ...story.songs])
      if (song?.image && !art.has(song.title)) art.set(song.title, song.image);
  }
  const palette = [
    ...new Set(
      stories.flatMap((story) => (story.accent ? [story.accent] : [])),
    ),
  ];
  const age = stories.find((story) => story.quiz?.after != null)?.quiz?.after;
  return { art, palette, age };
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
    <div className="wrapped-cards">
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
  const [png, setPng] = useState("");
  const [saved, setSaved] = useState("");
  const key = JSON.stringify([card, cardStyle]);
  useEffect(() => {
    let live = true;
    drawCard(card, cardStyle, seed).then(
      (drawn) => live && setPng(drawn),
      () => undefined,
    );
    return () => {
      live = false;
    };
    // The card is redrawn only when what it shows changes.
  }, [key, seed]);
  const save = () => {
    setSaved("Saving…");
    void fetch(png).then(response => response.blob()).then(blob => {
      downloadStoredFile(blob, card.title, "png");
      setSaved("Download started");
    }).catch(() => setSaved("Couldn't download"));
  };
  return (
    <figure className="wrapped-card" style={style}>
      {png ? (
        <img src={png} alt={card.title} draggable={false} />
      ) : (
        <span className="wrapped-card-wait">
          <LoaderCircle className="spin" size={28} aria-label="Drawing" />
        </span>
      )}
      <figcaption>
        <button disabled={!png} onClick={save}>
          <Download size={16} />
          {saved || "Download card"}
        </button>
      </figcaption>
    </figure>
  );
}

/** Spotify flashes its cheers as the count climbs, ending on the last. */
function Tiers({ tiers, reduceMotion }: { tiers: WrappedLine[]; reduceMotion: boolean }) {
  const [shown, setShown] = useState(-1);
  useEffect(() => {
    if (reduceMotion) return;
    const timers = tiers.map((_, at) =>
      window.setTimeout(
        () => setShown(at),
        LEAD_MS + ((at + 1) * 1400) / tiers.length,
      ),
    );
    return () => timers.forEach(window.clearTimeout);
  }, [tiers, reduceMotion]);
  const tier = reduceMotion ? tiers.at(-1) : tiers[shown];
  if (!tier) return null;
  return (
    <span
      key={shown}
      className="wrapped-tier"
      style={
        { "--tier": tier.colour ?? "var(--wrapped-accent)" } as CSSProperties
      }
    >
      {tier.text}
    </span>
  );
}

/** Spotify counts its big numbers up; so does this. */
function CountUp({
  value,
  from = 0,
  delay = 0,
  reduceMotion,
}: {
  value: number;
  from?: number;
  delay?: number;
  reduceMotion: boolean;
}) {
  const [shown, setShown] = useState(from);
  useEffect(() => {
    if (reduceMotion) return;
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now + delay;
      const progress = Math.min(Math.max((now - start) / 1400, 0), 1);
      setShown(
        Math.round(from + (value - from) * (1 - Math.pow(1 - progress, 3))),
      );
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, from, delay, reduceMotion]);
  return <>{(reduceMotion ? value : shown).toLocaleString()}</>;
}
