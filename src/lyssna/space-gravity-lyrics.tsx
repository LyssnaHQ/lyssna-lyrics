import { joinText } from "./word-groups";
import { useLatest } from "../component-refs";
import type { PositionFrame } from "../playback";
import { upperBound } from "../timeline";
import { lyricDirection, rightToLeftSong } from "./text-direction";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import {
  lineBlur,
  tuneMotion,
  vocalGap,
} from "./lyric-motion";
import type { AnimatorSettings } from "./animator-tuning";
import { LyricAnimator } from "./lyric-animator";
import { presetOf } from "./animator-tuning";
import { LyricWord } from "./lyric-word";
import { gravityRainbow, rainbowMode } from "./rainbow-text";
import { LyricCountdown } from "./lyric-countdown";
import {
  gravityAnchor, gravityRole, prepareGravity, visibleGravity,
  type Entity, type Role,
} from "./gravity-timeline";
import { activeLines, lineClock } from "./lyric-timeline";
import { GRAVITY } from "./space-gravity";
import { runGravityScene, type GravityBody, type GravityView } from "./gravity-scene";
import type { Line, Lyrics } from "./types";
import { HighlighterWords, nextMarkerStarts, type InkFrames } from "./highlighter";
import type { VisualiserFrame } from "./visualiser-frame";

/** Groups shown words by their source line, keeping first-seen order. */
function groupByLine(entities: Entity[]) {
  const groups = new Map<number, Entity[]>();
  for (const entity of entities) {
    const group = groups.get(entity.line) ?? [];
    group.push(entity);
    groups.set(entity.line, group);
  }
  return [...groups.entries()];
}

let kept: { signature: string; bodies: Map<string, GravityBody> } | undefined;

/** One floating word. Memoised: while a song plays only the words whose
 *  role or ink changes re-render, not every word on every frame. */
const GravityWord = memo(function GravityWord({
  entity,
  role,
  exiting,
  markerLine,
  followingStart,
  rainbow,
  inkTime,
  inkFrames,
  wordRef,
  onSeek,
}: {
  entity: Entity;
  role: Role;
  exiting: boolean;
  markerLine?: Line;
  followingStart?: number;
  rainbow?: ReturnType<typeof gravityRainbow>;
  /** Song time for the Highlighter's pen: -Infinity before the word,
   *  Infinity after it, so only the sung word changes per frame. */
  inkTime: number | "live";
  inkFrames: InkFrames;
  wordRef: (element: HTMLElement | null) => void;
  onSeek: (position: number) => void;
}) {
  const element = useRef<HTMLButtonElement | null>(null);
  // Build a pen line only for mounted words while Highlighter is on.
  const ink = useMemo(() => markerLine && ({
    ...markerLine,
    start_ms: entity.start,
    end_ms: entity.end,
    text: joinText(entity.words),
    words: entity.words,
  }), [markerLine, entity]);
  const attach = useCallback((node: HTMLButtonElement | null) => { element.current = node; wordRef(node); }, [wordRef]);
  useLayoutEffect(() => {
    const word = element.current;
    if (word) return rainbow?.observe(word);
  }, [rainbow, entity, ink]);
  return (
    <button
      ref={attach}
      className={`gravity-word ${role} ${entity.opposite ? "opposite" : ""} ${entity.background ? "background" : ""} ${exiting ? "exiting" : ""}`}
      style={rainbow ? { "--rainbow-phrase-x": `${entity.phraseOffset * -0.52}em` } as CSSProperties : undefined}
      onClick={() => onSeek(entity.start)}
      tabIndex={exiting ? -1 : 0}
    >
      {ink ? (
        <HighlighterWords line={ink} time={inkTime} frames={inkFrames} followingStart={entity.nextWordStart ?? followingStart} />
      ) : (
        <LyricWord words={entity.words} />
      )}
    </button>
  );
});

function GravityAnnotation({ line, time }: { line: Line; time: number }) {
  return <div className="lyric-translation gravity-translation" dir="auto">
    {line.words.length ? line.words.map((word, index) => (
      <span key={index} style={{ opacity: time >= word.start_ms ? 1 : 0.55 }}>{word.text}</span>
    )) : line.text}
  </div>;
}

/** Space Gravity: sung words float in zero gravity around the artwork. */
export function SpaceGravityLyrics({
  lyrics,
  time,
  frameConsumer,
  offset,
  reduceMotion,
  rainbow,
  tuning,
  onSeek,
  credits,
  highlighter,
  wordDensity,
  maxRotation,
  rotationSpeed,
  bounceWords,
  currentLineOnly,
  linkWidth = 1,
  visualiser,
}: {
  lyrics: Lyrics;
  time: number;
  frameConsumer?: PositionFrame;
  offset: number;
  reduceMotion: boolean;
  rainbow: boolean;
  wordDensity: number;
  maxRotation: number;
  rotationSpeed: number;
  bounceWords: boolean;
  currentLineOnly: boolean;
  /** The Highlighter's ink colour: each word gets its pen instead of the
   *  usual sweep. */
  highlighter?: string;
  /** Connecting lines' width as a share of the Highlighter's band; 0
   *  turns them off. */
  linkWidth?: number;
  visualiser?: RefObject<VisualiserFrame | null>;
  tuning?: AnimatorSettings;
  onSeek: (position: number) => void;
  credits: ReactNode;
}) {
  // The same lyrics can arrive again (cached, then fetched) when a song
  // comes back; only new words start the field over.
  const rightToLeft = useMemo(() => rightToLeftSong(lyrics.lines), [lyrics.lines]);
  const signature = useMemo(() => JSON.stringify(lyrics.lines), [lyrics.lines]);
  const hasAnnotations = useMemo(() => lyrics.lines.some(line => line.reading || line.translatedLine), [lyrics.lines]);
  const prepared = useMemo(
    () => prepareGravity(lyrics),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature],
  );
  const gap = vocalGap(lyrics.lines, time);
  const markerEnabled = !!highlighter;
  const markerStarts = useMemo(() => markerEnabled ? nextMarkerStarts(lyrics.lines) : undefined,
    [markerEnabled, lyrics.lines]);
  const linked = markerEnabled && linkWidth > 0;
  const waitKey = gap ? `wait:${gap.start}:${gap.end}` : "";
  const stage = useRef<HTMLDivElement>(null);
  // Lead words that fit the free play area; measured by the frame loop.
  const [baselineCount, setBaselineCount] = useState<number>(GRAVITY.minVisibleWords);
  const count = Math.round(baselineCount * wordDensity / 100);
  const boundary = lineClock(prepared.boundaries, time);
  const annotationLines = useMemo(() => hasAnnotations ? activeLines(lyrics.lines, boundary) : [],
    [hasAnnotations, lyrics.lines, boundary]);
  const anchor = useMemo(() => gravityAnchor(prepared, boundary), [prepared, boundary]);
  const anchorLine = anchor.line;
  const visible = useMemo(() => visibleGravity(prepared, boundary, count, currentLineOnly, anchor),
    [prepared, boundary, count, currentLineOnly, anchor]);
  const shownKeys = useMemo(() => {
    const keys = new Set(visible.map(entity => entity.key));
    if (waitKey) keys.add(waitKey);
    return keys;
  }, [visible, waitKey]);
  // Each departing batch keeps its own fade, even when more words leave.
  const [leaving, setLeaving] = useState(() => new Map<Entity, number>());
  const [fadeTimers] = useState(() => new Set<number>());
  const previous = useRef<{ prepared: typeof prepared; visible: Entity[] }>(undefined);
  useEffect(() => {
    return () => {
      for (const timer of fadeTimers) window.clearTimeout(timer);
      fadeTimers.clear();
    };
  }, [prepared]);
  useEffect(() => {
    const before = previous.current;
    previous.current = { prepared, visible };
    if (before?.prepared !== prepared) {
      setLeaving((current) => current.size ? new Map() : current);
      return;
    }
    const now = new Set(visible);
    const gone = before.visible.filter((entity) => !now.has(entity));
    if (!gone.length) return;
    const timer = window.setTimeout(() => {
      fadeTimers.delete(timer);
      setLeaving((current) => {
        // A word that leaves again after a seek belongs to its newer batch.
        const expired = gone.filter((entity) => current.get(entity) === timer);
        if (!expired.length) return current;
        const remaining = new Map(current);
        for (const entity of expired) remaining.delete(entity);
        return remaining;
      });
    }, GRAVITY.presenceFadeMs + 40);
    fadeTimers.add(timer);
    setLeaving((current) => {
      const fading = new Map(current);
      for (const entity of gone) fading.set(entity, timer);
      return fading;
    });
  }, [prepared, visible]);
  // Keep departing nodes mounted until the fade timer takes ownership.
  const shownLines = useMemo(() => {
    const shown = [...visible];
    if (previous.current?.prepared === prepared) {
      for (const entity of leaving.keys()) if (!shownKeys.has(entity.key)) shown.push(entity);
      if (currentLineOnly) for (const entity of previous.current.visible)
        if (!leaving.has(entity) && !shownKeys.has(entity.key)) shown.push(entity);
    }
    return groupByLine(shown);
  }, [visible, prepared, leaving, shownKeys, currentLineOnly]);

  const rainbowWords = useMemo(() => rainbow ? gravityRainbow() : undefined, [rainbow]);
  useLayoutEffect(() => rainbowWords?.flush());

  const [elements] = useState(() => new Map<string, HTMLElement>());
  const stageView = useRef<GravityView>(undefined);
  // Words keep their places when the view remounts for the same lyrics,
  // as when a song briefly loses and regains its lyrics.
  const [bodies] = useState(() => {
    if (kept?.signature !== signature) return new Map<string, GravityBody>();
    for (const body of kept.bodies.values()) body.entryFrame = 0;
    return kept.bodies;
  });
  const fieldOf = useRef(signature);
  const lastTime = useRef(time);
  const settings = {
    maxRotation, rotationSpeed, bounceWords, shownKeys, prepared,
    reduceMotion, waitKey, linkWidth, visualiser,
  };
  const live = useLatest(settings);
  const links = useRef<SVGSVGElement>(null);
  // A stable seek handler, so floating words skip re-rendering.
  const seekTo = useLatest(onSeek);
  const [seek] = useState(() => (position: number) => seekTo.current(position));
  useEffect(() => {
    // A new song starts every word fresh.
    if (fieldOf.current === signature) return;
    fieldOf.current = signature;
    bodies.clear();
    refs.clear();
  }, [signature]);
  useEffect(
    () => () => {
      kept = { signature: fieldOf.current, bodies };
    },
    [],
  );
  // One stable ref callback per word. An inline callback would be detached
  // and reattached on every render (every frame while playing), and its
  // cleanup would respawn the word each time.
  const [refs] = useState(() => new Map<string, (element: HTMLElement | null) => void>());
  const refFor = (key: string) => {
    let callback = refs.get(key);
    if (!callback) {
      callback = (element) => {
        const previous = elements.get(key);
        if (previous === element) return;
        if (previous) stageView.current?.remove(previous);
        if (element) {
          elements.set(key, element);
          stageView.current?.add(element);
        } else elements.delete(key);
      };
      refs.set(key, callback);
    }
    return callback;
  };

  useEffect(() => runGravityScene({
    stage, stageView, elements, bodies, live, links, lastTime, setBaselineCount,
  }), []);

  // Let the sung syllables stand out against the words' floating motion.
  const animator = useRef<LyricAnimator>(undefined);
  const tuningKey = useMemo(() => JSON.stringify(tuning ?? {}), [tuning]);
  useLayoutEffect(() => {
    tuneMotion(JSON.parse(tuningKey));
    const instance = new LyricAnimator(
      lyrics,
      (index) =>
        stage.current?.querySelector<HTMLElement>(
          `.gravity-line[data-line="${index}"]`,
        ) ?? null,
      reduceMotion,
      false,
      stage.current?.ownerDocument.defaultView ?? window,
      1.45,
    );
    animator.current = instance;
    return instance.attachClock(stage.current);
  }, [lyrics, reduceMotion, highlighter, tuningKey]);
  const countdown = useRef<((position: number) => void) | undefined>(undefined);
  const [inkFrames] = useState<InkFrames>(() => new Set());
  const paint = useCallback((position: number) => {
    if (Math.abs(position - lastTime.current) > 1500) animator.current?.reset();
    lastTime.current = position;
    animator.current?.update(position);
    countdown.current?.(position);
    for (const draw of inkFrames) draw(position);
  }, [inkFrames]);

  const committedTime = useRef(time);
  useLayoutEffect(() => {
    // Fade timers can change the mounted words between player ticks.
    // Keep the live position when the parent clock has not advanced.
    paint(committedTime.current === time ? lastTime.current : time);
    committedTime.current = time;
  }, [paint, time, lyrics, reduceMotion, tuningKey, highlighter, shownLines]);

  // Physics reads the live clock independently. React handles visibility
  // changes and seeks, plus a periodic update for the queue and credits.
  useLayoutEffect(() => {
    if (!frameConsumer) return;
    const { boundaries } = prepared;
    const limit = Math.min(time + 100, boundaries[upperBound(boundaries, time)] ?? Infinity);
    frameConsumer.current = position => {
      const next = position + offset;
      if (next < time || next >= limit) return false;
      paint(next);
      return true;
    };
    return () => { frameConsumer.current = undefined; };
  }, [frameConsumer, prepared, time, offset, paint]);

  return (
    <div
      data-animator={presetOf(tuning)}
      data-rainbow-lyrics={rainbowMode(rainbow, reduceMotion)}
      className={`gravity-lyrics space-gravity ${highlighter ? "highlighter" : ""}`}
      style={
        highlighter
          ? ({ "--highlighter-ink": highlighter } as CSSProperties)
          : undefined
      }
    >
      <div
        className="gravity-stage"
        ref={stage}
        aria-label="Space Gravity lyrics"
      >
        {linked && (
          <svg key={signature} className="gravity-links" ref={links} aria-hidden="true" />
        )}
        {shownLines.map(([index, entities]) => {
          const line = lyrics.lines[index];
          // Like the normal view, lines blur by their distance from the line
          // being sung.
          const distance = Math.abs(entities[0].lead - anchorLine);
          const state =
            time >= line.end_ms
              ? "past"
              : time >= line.start_ms
                ? "active"
                : "";
          return (
            // A box-less wrapper so the lyric animator finds this line's
            // syllables, and the normal lyric styles apply to them.
            <div
              key={index}
              dir={lyricDirection(line.text, line.direction)}
              className={`gravity-line lyric-line ${state} ${line.background ? "background-vocal" : ""}`}
              data-line={index}
              style={
                {
                  "--blur": `${reduceMotion || currentLineOnly ? 0 : lineBlur(distance)}px`,
                } as CSSProperties
              }
            >
              {entities.map((entity) => {
                const lead = prepared.leads[entity.lead];
                const role = gravityRole(entity, lead, time, prepared.finalEnd);
                const exiting = !shownKeys.has(entity.key);
                return (
                  <GravityWord
                    key={entity.key}
                    entity={entity}
                    role={role}
                    exiting={exiting}
                    markerLine={markerEnabled ? line : undefined}
                    followingStart={entity.background ? undefined : markerStarts?.[index]}
                    rainbow={rainbowWords}
                    inkFrames={inkFrames}
                    inkTime={
                      !markerEnabled || time < entity.start
                        ? -Infinity
                        : time < entity.end
                          ? "live"
                          : Infinity
                    }
                    wordRef={refFor(entity.key)}
                    onSeek={seek}
                  />
                );
              })}
            </div>
          );
        })}
        {gap && (
          <LyricCountdown
            key={waitKey}
            ref={refFor(waitKey)}
            rightToLeft={rightToLeft}
            className="gravity-wait"
            gap={gap}
            clock={countdown}
            reduceMotion={reduceMotion}
          />
        )}
      </div>
      <div className="gravity-credits">
        {annotationLines.flatMap(index => {
          const { reading, translatedLine } = lyrics.lines[index];
          return [reading, translatedLine].map((line, kind) => line && <GravityAnnotation key={`${index}:${kind}`} line={line} time={time} />);
        })}
        {credits}
      </div>
    </div>
  );
}
