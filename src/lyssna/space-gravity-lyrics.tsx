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
import { alignRainbowText, rainbowMode } from "./rainbow-text";
import { LyricCountdown } from "./lyric-countdown";
import {
  gravityAnchor, gravityRole, prepareGravity, visibleGravity,
  LINK_LEAD_MS, MAX_LINK_TRAVEL_MS, type Entity, type Role,
} from "./gravity-timeline";
import { activeLines, lineClock } from "./lyric-timeline";
import {
  adjustRotation,
  bounceWordsApart,
  createBody,
  GRAVITY,
  hash,
  lineLayout,
  random,
  measure,
  spawn,
  staticLayout,
  step,
  trackWindow,
  visibleWordCount,
  type Body,
  type Field,
  type Rect,
  type WindowMotion,
} from "./space-gravity";
import { windowPosition } from "./window-activity";
import type { Line, Lyrics } from "./types";
import { HighlighterWords, highlighterAnchors, nextMarkerStarts, type InkAnchor, type InkFrames } from "./highlighter";
import { frameDue } from "./frame-cap";
import { trackGravityStage } from "../gravity-frame";
import { collideWithVisualiser, type VisualiserFrame } from "./visualiser-frame";
import { cubicCommand, GravityLinkTrail, interpolatePoint } from "./gravity-link-trail";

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

function relative(element: Element | null | undefined, stage: DOMRect) {
  const rect = element?.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return undefined;
  return {
    left: rect.left - stage.left,
    top: rect.top - stage.top,
    right: rect.right - stage.left,
    bottom: rect.bottom - stage.top,
  };
}
const union = (rects: (Rect | undefined)[]) =>
  rects.reduce<Rect | undefined>(
    (all, rect) =>
      !rect
        ? all
        : !all
          ? rect
          : {
              left: Math.min(all.left, rect.left),
              top: Math.min(all.top, rect.top),
              right: Math.max(all.right, rect.right),
              bottom: Math.max(all.bottom, rect.bottom),
            },
    undefined,
  );
const contains = (outer: Rect | undefined, inner: Rect | undefined) =>
  !!outer &&
  !!inner &&
  outer.left <= inner.left &&
  outer.top <= inner.top &&
  outer.right >= inner.right &&
  outer.bottom >= inner.bottom;

/** Where words may float on this page, as the fork measures it: the whole
 * page above the credits. Over Canvas only the song details and controls
 * block words; otherwise words also drift around the artwork, above it and
 * below the title. Lines start laid out in the lyrics column. */
type GravityField = Field & { bars?: Rect };

function measureField(stage: HTMLElement, visualiser?: HTMLCanvasElement): GravityField {
  const box = stage.getBoundingClientRect();
  const page = stage.closest(".lyrics-page");
  const bounds = { width: stage.clientWidth, height: stage.clientHeight };
  const bars = relative(visualiser, box);
  const canvas =
    !!page?.matches(".canvas-lyrics:not(.narrow)") &&
    !page.matches(".no-artwork");
  const footer = relative(page?.querySelector(".gravity-credits"), box);
  const column = relative(page?.querySelector(".lyrics-body"), box);
  const area = { left: 0, top: 0, right: bounds.width, bottom: bounds.height };
  area.bottom = Math.min(area.bottom, footer?.top ?? area.bottom);
  const toolbar = relative(page?.querySelector(".lyrics-toolbar"), box);
  // Title and artists sit together; the full screen controls can be far
  // from them (over a canvas, title bottom left and controls top left), so
  // they block on their own rather than as one box across the page.
  const dock = union(
    [".lyrics-title", ".lyrics-artists"].map((selector) =>
      relative(page?.querySelector(selector), box),
    ),
  );
  const controls = relative(
    page?.querySelector(".lyrics-fullscreen-controls"),
    box,
  );
  const cover = canvas
    ? undefined
    : relative(
        page?.querySelector(".lyrics-media .cover") ??
          page?.querySelector(".lyrics-media"),
        box,
      );
  return {
    bounds,
    bars: bars && box.width && box.height ? {
      left: bars.left * bounds.width / box.width, right: bars.right * bounds.width / box.width,
      top: bars.top * bounds.height / box.height, bottom: bars.bottom * bounds.height / box.height,
    } : undefined,
    area,
    layout: column && {
      ...column,
      bottom: Math.min(column.bottom, area.bottom),
    },
    footer,
    cover,
    blockers: [
      dock,
      controls,
      contains(dock, toolbar) ||
      contains(controls, toolbar) ||
      contains(cover, toolbar)
        ? undefined
        : toolbar,
    ].filter((rect): rect is Rect => !!rect),
  };
}

type GravityBody = Body & { spawned: boolean; entryFrame?: number; previousAngle?: number };

function spawnLines(
  lines: Map<string, string[]>,
  bodies: Map<string, GravityBody>,
  elements: Map<string, HTMLElement>,
  byKey: ReadonlyMap<string, Entity>,
  field: GravityField,
  element: HTMLElement,
  reduceMotion: boolean,
  renderFrame: number,
) {
  // Each new word starts near its place in its line, laid out across
  // the play area and centred in it, then drifts from there.
  // Beside artwork, words start in the lyrics column. Over a canvas
  // nothing needs dodging, so they start spread across the stage.
  const spread = !field.cover && !!element.closest(".canvas-lyrics");
  const area = spread ? field.area! : (field.layout ?? field.area!);
  const occupied: GravityBody[] = [];
  for (const [key, body] of bodies)
    if (body.spawned && elements.has(key)) occupied.push(body);
  for (const keys of lines.values()) {
    const members = keys.map((key) => bodies.get(key)!);
    if (members.every((body) => body.spawned)) continue;
    const width = area.right - area.left - GRAVITY.edgePadding * 2;
    const layout = lineLayout(
      members,
      width,
      !!byKey.get(keys[0])?.opposite,
      spread ? Math.max(...members.map((body) => body.height)) * 1.1 : 0,
    );
    // Spread lines each start at their own seeded spot across the
    // stage, so lines don't all pile up from the middle and get pushed
    // to one side.
    const placeX = spread ? random(hash(`${keys[0]}:x`)) * 2 - 1 : 0,
      placeY = spread ? random(hash(`${keys[0]}:y`)) * 2 - 1 : 0;
    const edges = layout.places.map((place, index) => [
      place.x - members[index].width / 2,
      place.x + members[index].width / 2,
    ]);
    const rowWidth =
      Math.max(...edges.map(([, right]) => right)) -
      Math.min(...edges.map(([left]) => left));
    const slackX = Math.max(0, width - rowWidth) / 2,
      slackY = Math.max(0, area.bottom - area.top - layout.height) / 2;
    const top =
      area.top +
      (area.bottom - area.top - layout.height) / 2 +
      placeY * slackY * 0.8;
    members.forEach((body, index) => {
      body.naturalX =
        area.left +
        GRAVITY.edgePadding +
        layout.places[index].x +
        placeX * slackX * 0.8;
      body.naturalY = top + layout.places[index].y;
    });
    for (const body of members) {
      if (body.spawned) continue;
      spawn(body, occupied, field, reduceMotion);
      body.spawned = true;
      body.entryFrame = renderFrame;
      occupied.push(body);
    }
  }
}

let kept: { signature: string; bodies: Map<string, GravityBody> } | undefined;

const SVG = "http://www.w3.org/2000/svg";
interface TrailPose {
  entry: { x: number; y: number };
  exit: { x: number; y: number };
  angle: number;
  band: number;
}

interface TrailLink {
  from: Entity;
  to: Entity;
  begin: number;
  finish: number;
  wordAt: number;
  trail?: GravityLinkTrail;
  path?: SVGPathElement;
  geometry?: string;
  dash?: string;
  offset?: string;
}

const sheets = new WeakMap<SVGSVGElement, {
  links: Map<string, TrailLink>;
}>();

function wordPose(body: GravityBody, word: HTMLElement): TrailPose {
  const angle = body.angle * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const ink = highlighterAnchors.get(word);
  const reach = body.width / 2 - Math.min(body.width / 4, body.height * 0.2);
  const project = (anchor: InkAnchor | undefined, side: -1 | 1) => {
    const x = (anchor ? anchor.x - body.width / 2 : side * reach) * body.scale;
    const y = anchor ? (anchor.y - body.height / 2) * body.scale : 0;
    return { x: body.x + cos * x - sin * y, y: body.y + sin * x + cos * y };
  };
  return {
    entry: project(ink?.entry, -1),
    exit: project(ink?.exit, 1),
    angle,
    band: body.height * body.scale * 0.84,
  };
}

function timeLink(from: Entity, to: Entity, a: TrailPose, b: TrailPose): TrailLink {
  const distance = Math.hypot(b.entry.x - a.exit.x, b.entry.y - a.exit.y);
  const travel = Math.min(MAX_LINK_TRAVEL_MS, Math.max(135, 90 + distance * 1.1));
  const finish = Math.max(from.start + 16, to.start - LINK_LEAD_MS);
  const depart = Math.min(from.start + Math.min(90, (from.end - from.start) * 0.28),
    Math.max(from.start, finish - 70));
  const wordLength = Math.hypot(b.exit.x - b.entry.x, b.exit.y - b.entry.y);
  const curveLength = Math.max(1, distance * 1.2);
  return {
    from, to, finish,
    begin: Math.max(depart, finish - travel),
    wordAt: Math.min(0.9, Math.max(0.45, curveLength / (curveLength + wordLength))),
  };
}

const coordinates = (point: { x: number; y: number }) =>
  `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;

function trailCurve(link: TrailLink, a: TrailPose, b: TrailPose, fraction: number, dt?: number) {
  const start = a.exit, end = b.entry;
  const reach = Math.min(160, Math.hypot(end.x - start.x, end.y - start.y) * 0.45);
  const swing = ((link.from.seed % 200) / 100 - 1) * Math.PI / 12;
  const out = a.angle, into = b.angle;
  const first = { x: start.x + Math.cos(out + swing) * reach, y: start.y + Math.sin(out + swing) * reach };
  const second = { x: end.x - Math.cos(into - swing) * reach, y: end.y - Math.sin(into - swing) * reach };
  if (dt === undefined) {
    link.trail = undefined;
    return cubicCommand(start, first, second, end, fraction);
  }
  const trail = link.trail ??= new GravityLinkTrail();
  return trail.draw(start, first, second, end, out, into, dt, fraction);
}

const TRAIL_DELAY_MS = 2280;
const MAX_TRAIL_WORDS = 10;

function linkReveal(link: TrailLink, time: number) {
  const progress = Math.min(1, Math.max(0, (time - link.begin) / (link.finish - link.begin)));
  return progress * progress * (3 - 2 * progress);
}

function tailTrim(link: TrailLink, time: number) {
  const begin = Math.max(link.finish, link.from.start + TRAIL_DELAY_MS);
  const end = Math.max(link.finish, link.to.start) + TRAIL_DELAY_MS;
  const progress = Math.max(0, Math.min(1, (time - begin) / Math.max(1, end - begin)));
  return progress * progress * (3 - 2 * progress);
}

/** Split adjacent passes at the same point and tangent under the word.
 *  Separate passes can multiply at crossings without doubling at the joins. */
function paintPass(sheet: SVGSVGElement, link: TrailLink, geometry: string, width: number, trim: number) {
  let path = link.path;
  if (!path) {
    path = sheet.ownerDocument.createElementNS(SVG, "path");
    path.setAttribute("pathLength", "1");
    sheet.append(path);
    link.path = path;
  }
  if (link.geometry !== geometry) {
    link.geometry = geometry;
    path.setAttribute("d", geometry);
  }
  const size = `${width.toFixed(1)}px`;
  const dash = trim > 0 ? `${(1 - trim).toFixed(4)} 2` : "none";
  const offset = trim > 0 ? (-trim).toFixed(4) : "0";
  if (path.style.strokeWidth !== size) path.style.strokeWidth = size;
  if (link.dash !== dash || link.offset !== offset) {
    path.style.strokeDasharray = link.dash = dash;
    path.style.strokeDashoffset = link.offset = offset;
  }
}

function drawLinks(
  sheet: SVGSVGElement,
  entities: ReadonlyMap<string, Entity>,
  bodies: Map<string, GravityBody>,
  elements: Map<string, HTMLElement>,
  time: number,
  width: number,
  dt?: number,
) {
  let state = sheets.get(sheet);
  if (!state) sheets.set(sheet, state = { links: new Map() });
  const poses = new Map<string, TrailPose>();
  const pose = (key: string) => {
    const cached = poses.get(key);
    if (cached) return cached;
    const body = bodies.get(key), word = elements.get(key);
    if (!body?.spawned || !word) return;
    const next = wordPose(body, word);
    poses.set(key, next);
    return next;
  };

  const next = new Map<string, TrailLink>();
  const incoming = new Set<string>();
  if (width > 0) {
    for (const word of elements.keys()) {
      const to = entities.get(word), from = to?.previous;
      if (!to || !from || to.start - time > MAX_LINK_TRAVEL_MS + LINK_LEAD_MS) continue;
      if (time >= Math.max(to.start, from.start + 16) + TRAIL_DELAY_MS) continue;
      const a = pose(from.key), b = pose(to.key);
      if (!a || !b) continue;
      const link = state.links.get(from.key) ?? timeLink(from, to, a, b);
      if (time < link.begin || tailTrim(link, time) >= 1) continue;
      next.set(from.key, link);
      incoming.add(to.key);
    }
  }

  const drawn = new Map<string, TrailLink>();
  for (const [head, first] of next) {
    if (incoming.has(head)) continue;
    const run: { link: TrailLink; reveal: number }[] = [];
    for (let link: TrailLink | undefined = first; link; link = next.get(link.to.key)) {
      const reveal = linkReveal(link, time);
      run.push({ link, reveal });
      if (reveal < 1) break;
    }
    for (const [index, { link, reveal }] of run.entries()) {
      // Retract the oldest link as the tip approaches the eleventh word.
      const replacement = run[index + MAX_TRAIL_WORDS - 1];
      const countTrim = replacement ? Math.min(1, replacement.reveal / replacement.link.wordAt) : 0;
      const trim = Math.max(tailTrim(link, time), countTrim);
      if (trim >= 1) continue;
      const a = pose(link.from.key)!;
      const b = pose(link.to.key)!;
      const midpoint = interpolatePoint(a.entry, a.exit, 0.5);
      let geometry = `M${coordinates(midpoint)}L${coordinates(a.exit)}`;
      geometry += trailCurve(link, a, b, Math.min(1, reveal / link.wordAt), dt);
      if (reveal >= link.wordAt) {
        const throughWord = (reveal - link.wordAt) / (1 - link.wordAt);
        const joinsNext = index + 1 < run.length;
        const tip = interpolatePoint(b.entry, b.exit, joinsNext ? 0.5 : throughWord);
        geometry += `L${coordinates(tip)}`;
      }
      // Keep this trail behind the timed pen. A link can retract or
      // disappear mid-word without changing the word's marker shape.
      paintPass(sheet, link, geometry, Math.min(a.band, b.band) * width, trim);
      drawn.set(link.from.key, link);
    }
  }

  for (const [key, link] of state.links) {
    if (!drawn.has(key)) link.path?.remove();
  }
  state.links = drawn;
}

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
  rainbow: boolean;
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
    text: entity.words.map(word => word.text).join(""),
    words: entity.words,
  }), [markerLine, entity]);
  const attach = useCallback((node: HTMLButtonElement | null) => { element.current = node; wordRef(node); }, [wordRef]);
  useLayoutEffect(() => {
    const word = element.current;
    if (!rainbow || !word) return;
    const align = () => alignRainbowText([word]);
    align();
    const resize = new ResizeObserver(align);
    resize.observe(word);
    return () => resize.disconnect();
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
  const fadeTimers = useRef(new Set<number>());
  const previous = useRef<{ prepared: typeof prepared; visible: Entity[] }>(undefined);
  useEffect(() => {
    const timers = fadeTimers.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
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
      fadeTimers.current.delete(timer);
      setLeaving((current) => {
        // A word that leaves again after a seek belongs to its newer batch.
        const expired = gone.filter((entity) => current.get(entity) === timer);
        if (!expired.length) return current;
        const remaining = new Map(current);
        for (const entity of expired) remaining.delete(entity);
        return remaining;
      });
    }, GRAVITY.presenceFadeMs + 40);
    fadeTimers.current.add(timer);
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

  const elements = useRef(new Map<string, HTMLElement>());
  const stageView = useRef<ReturnType<typeof trackGravityStage>>(undefined);
  // Words keep their places when the view remounts for the same lyrics,
  // as when a song briefly loses and regains its lyrics.
  const [restored] = useState(() => {
    if (kept?.signature !== signature) return new Map<string, GravityBody>();
    for (const body of kept.bodies.values()) body.entryFrame = 0;
    return kept.bodies;
  });
  const bodies = useRef(restored);
  const fieldOf = useRef(signature);
  const lastTime = useRef(time);
  const live = useRef({
    maxRotation, rotationSpeed, bounceWords,
    shownKeys,
    prepared,
    reduceMotion,
    waitKey,
    linkWidth,
    visualiser,
  });
  live.current = {
    maxRotation, rotationSpeed, bounceWords,
    shownKeys,
    prepared,
    reduceMotion,
    waitKey,
    linkWidth,
    visualiser,
  };
  const links = useRef<SVGSVGElement>(null);
  // A stable seek handler, so floating words skip re-rendering.
  const seekTo = useRef(onSeek);
  seekTo.current = onSeek;
  const [seek] = useState(() => (position: number) => seekTo.current(position));
  useEffect(() => {
    // A new song starts every word fresh.
    if (fieldOf.current === signature) return;
    fieldOf.current = signature;
    bodies.current.clear();
    refs.current.clear();
  }, [signature]);
  useEffect(
    () => () => {
      kept = { signature: fieldOf.current, bodies: bodies.current };
    },
    [],
  );
  // One stable ref callback per word. An inline callback would be detached
  // and reattached on every render (every frame while playing), and its
  // cleanup would respawn the word each time.
  const refs = useRef(new Map<string, (element: HTMLElement | null) => void>());
  const refFor = (key: string) => {
    let callback = refs.current.get(key);
    if (!callback) {
      callback = (element) => {
        const previous = elements.current.get(key);
        if (previous === element) return;
        if (previous) stageView.current?.remove(previous);
        if (element) {
          elements.current.set(key, element);
          stageView.current?.add(element);
        } else elements.current.delete(key);
      };
      refs.current.set(key, callback);
    }
    return callback;
  };

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const frameWindow = element.ownerDocument.defaultView ?? window;
    const view = stageView.current = trackGravityStage(element);
    for (const node of elements.current.values()) view.add(node);
    let frame = 0,
      renderFrame = 0,
      last = frameWindow.performance.now(),
      fieldAt = 0,
      field: GravityField | undefined,
      lastCanvas: HTMLCanvasElement | undefined,
      staticKey = "";
    const motion: WindowMotion = { vx: 0, vy: 0 };
    const tick = (now: number) => {
      frame = frameWindow.requestAnimationFrame(tick);
      if (!frameDue(last, now)) return;
      renderFrame += 1;
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      let measured = false;
      const visualiser = live.current.visualiser?.current;
      const canvas = visualiser?.canvas;
      if (view.takeStageResize() || !field || canvas !== lastCanvas || now - fieldAt > 250) {
        fieldAt = now;
        measured = true;
        lastCanvas = canvas;
        field = measureField(element, canvas);
        const next = visibleWordCount(field);
        setBaselineCount(next);
      }
      if (field.bounds.width < 1 || field.bounds.height < 1) return;
      const { shownKeys, prepared, reduceMotion, waitKey } = live.current;
      const { byKey } = prepared;
      let wordResized = false, needsSpawn = false;
      for (const [key, node] of elements.current) {
        const size = view.size(node);
        if (!size?.width || !size.height) continue;
        const entity = byKey.get(key);
        let body = bodies.current.get(key);
        if (!body) {
          body = {
            ...createBody(
              entity?.seed ?? hash(key),
              entity?.speed ?? 1,
              entity ? prepared.leads[entity.lead].start : 0,
              entity?.order ?? -1,
            ),
            spawned: false,
          };
          bodies.current.set(key, body);
        }
        if (!body.spawned && shownKeys.has(key)) needsSpawn = true;
        if (body.width !== size.width || body.height !== size.height) {
          measure(body, size.width, size.height);
          wordResized = true;
        }
      }
      // Moving bodies keep their coordinates between spawns.
      if (needsSpawn || reduceMotion) {
        const lines = new Map<string, string[]>();
        for (const key of shownKeys) {
          const node = elements.current.get(key);
          if (!node || !view.size(node)?.width || !bodies.current.has(key)) continue;
          const line = key === waitKey ? key : String(byKey.get(key)?.line);
          const group = lines.get(line);
          if (group) group.push(key);
          else lines.set(line, [key]);
        }
        if (needsSpawn) {
          spawnLines(lines, bodies.current, elements.current, byKey, field, element, reduceMotion, renderFrame);
        }
        if (reduceMotion) {
          const key = [...lines.values()].flat().join("|");
          if (key !== staticKey || measured || wordResized) {
            staticKey = key;
            staticLayout(
              [...lines.values()].map((keys) =>
                keys.map((key) => bodies.current.get(key)!),
              ),
              field,
            );
          }
        }
      }
      const active: GravityBody[] = [],
        exiting: GravityBody[] = [];
      for (const [key, body] of bodies.current) {
        if (!body.spawned || !elements.current.has(key)) continue;
        (shownKeys.has(key) ? active : exiting).push(body);
      }
      if (!reduceMotion) {
        trackWindow(
          motion,
          (frameWindow === window ? windowPosition() : undefined) ?? { x: frameWindow.screenX, y: frameWindow.screenY },
          dt,
        );
        const { maxRotation, rotationSpeed, bounceWords } = live.current;
        const adjust = maxRotation !== 180 || rotationSpeed !== 1;
        if (adjust) for (const body of active) body.previousAngle = body.angle;
        step(active, dt, field, motion, exiting);
        if (adjust) for (const body of active)
          adjustRotation(body, body.previousAngle!, maxRotation, rotationSpeed);
        if (visualiser && field.bars) {
          for (const body of active) {
            if (body.entryFrame !== renderFrame) collideWithVisualiser(body, visualiser, field.bars);
          }
        }
        if (bounceWords) bounceWordsApart(active, field);
      }
      // Words that left the screen start fresh when they return.
      for (const key of bodies.current.keys())
        if (!elements.current.has(key)) bodies.current.delete(key);
      for (const [key, node] of elements.current) {
        const body = bodies.current.get(key);
        if (!body?.spawned) continue;
        view.move(node, `translate3d(${body.x - body.width / 2}px, ${body.y - body.height / 2}px, 0) rotate(${body.angle}deg) scale(${body.scale})`);
      }
      if (links.current)
        drawLinks(
          links.current,
          byKey,
          bodies.current,
          elements.current,
          lastTime.current,
          live.current.linkWidth,
          reduceMotion ? undefined : dt,
        );
      for (const [key, node] of elements.current) {
        const body = bodies.current.get(key);
        if (!body?.spawned) continue;
        // Shown a frame after placing, so it fades in where it spawned.
        if (
          !node.hasAttribute("data-spawned") &&
          (reduceMotion || (body.entryFrame ?? 0) < renderFrame)
        )
          node.setAttribute("data-spawned", "");
      }
    };
    frame = frameWindow.requestAnimationFrame(tick);
    return () => {
      frameWindow.cancelAnimationFrame(frame);
      view.dispose();
      stageView.current = undefined;
    };
  }, []);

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
                    rainbow={rainbow}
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
