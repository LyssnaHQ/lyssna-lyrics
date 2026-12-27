import { isHexColor } from "../color";
import { fixed } from "./motion-format";
import { highlighterPieces, inkAt, type Piece } from "./highlighter-timing";
import { measure, pathAt, type Layout } from "./highlighter-layout";
import { highlighterAnchors, paint, setFloatingAnchors } from "./highlighter-paint";
import {
  Fragment,
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import type { Line } from "./types";
import type { AnimatedWord } from "./lyric-motion";
import { animatedLetters, appleWordTiming } from "./lyric-word";

export { highlighterPieces, inkAt, nextMarkerStarts, type Piece } from "./highlighter-timing";
export { highlighterAnchors, type InkAnchor } from "./highlighter-paint";
export { inkAlpha, inkDepth, restMark } from "./highlighter-layout";

/* Highlighter: a lyrics player where a marker pen highlights each line as
 * it is sung, after a screen recording of a highlighter-style lyrics
 * view. Each row gets one band of ink behind the text, a slanted rounded
 * stroke, with a brighter rounded pen tip at its end. Like a felt tip, the
 * band drifts a little across the row, its edges waver and carry a darker
 * line, the ink has a fine grain, and it starts a touch heavier. The live
 * end of the stroke follows the word's spring. Ink darkens where the pen lingers: a slow
 * word deepens while it is drawn, and where the singing pauses mid-line
 * the resting tip soaks in a darker mark. The pen glides after the song instead of snapping, and
 * sung lines keep their ink. Timed syllables set the pace; a line without
 * them is shared out over its words by letter count. */

/** Marker colours to pick from. The ink is laid see-through over the
 *  background, so these are bright; on dark backgrounds they read as a
 *  deeper shade, like the olive of yellow ink on black. */
export const MARKER_COLOURS = [
  ["#d4b80f", "Yellow"],
  ["#e07a1f", "Orange"],
  ["#e0479a", "Pink"],
  ["#a066e8", "Purple"],
  ["#3f8ee8", "Blue"],
  ["#3fbf5f", "Green"],
] as const;
export const DEFAULT_MARKER: string = MARKER_COLOURS[0][0];

/** The CSS colour for a saved marker choice. */
export const markerColour = (choice: string = DEFAULT_MARKER) =>
  choice === "cover"
    ? `var(--lyrics-cover-color, ${DEFAULT_MARKER})`
    : isHexColor(choice)
      ? choice
      : DEFAULT_MARKER;

/** Read every line before drawing any ink, including animation and resize
 *  frames. Interleaving those reads and writes forces a layout per line
 *  when the Highlighter is enabled midway through a song. */
const queued = new Map<object, () => () => void>();
let flushing = 0;
function batched(key: object, read: () => () => void) {
  queued.set(key, read);
  if (flushing) return;
  flushing = requestAnimationFrame(() => {
    flushing = 0;
    const jobs = [...queued.values()];
    queued.clear();
    jobs.map((read) => read()).forEach((write) => write());
  });
}

function cancelBatched(key: object) {
  queued.delete(key);
  if (flushing && !queued.size) {
    cancelAnimationFrame(flushing);
    flushing = 0;
  }
}

function pieceFill(spans: HTMLElement[], pieces: Piece[]) {
  const fills = new Array<number | undefined>(spans.length);
  const layers = new Array<boolean>(spans.length);
  let ordered = true;
  for (let i = 0; i < spans.length; i++) {
    if (i && !(pieces[i].start_ms >= pieces[i - 1].start_ms)) ordered = false;
    layers[i] = spans[i].hasAttribute("data-sync-layer");
  }
  let previous = NaN;
  let first = 0;
  return (position: number) => {
    // Finished pieces stay complete until a seek. Later pieces can overlap.
    if (position === previous) return;
    const forward = position > previous;
    if (!forward) first = 0;
    previous = position;
    for (let i = first; i < spans.length; i++) {
      const piece = pieces[i];
      // Initialize all spans once, then stop at the first untouched syllable.
      if (forward && ordered && position <= piece.start_ms) break;
      const value = inkAt(piece, position, piece.sungEnd ?? piece.end_ms);
      if (i === first && value === 1) first++;
      if (fills[i] === value) continue;
      // Only an early handoff needs a continuous fill alongside the marker.
      if (fills[i] === undefined || (fills[i] === 1) !== (value === 1))
        spans[i].toggleAttribute("data-ink-complete", value === 1);
      if (layers[i])
        spans[i].style.setProperty("--sync-ink", fixed(value * 100, 2) + "%");
      fills[i] = value;
    }
  };
}

export type InkFrames = Set<(time: number) => void>;

/** Active rows and floating words subscribe to the clock with "live".
 *  Resting rows use -Infinity before
 *  they start and Infinity after they finish. */
export const HighlighterWords = memo(function HighlighterWords({
  line,
  time,
  followingStart,
  frames,
  appleStyle = false,
}: {
  line: Line;
  time: number | "live";
  followingStart?: number;
  frames?: InkFrames;
  appleStyle?: boolean;
}) {
  const pieces = useMemo(() => highlighterPieces(line, followingStart), [line, followingStart]);
  // Syllables of one word stay together, so rows break only between
  // words.
  const words = useMemo(() => {
    const groups: number[][] = [[]];
    pieces.forEach((piece, index) => {
      groups.at(-1)!.push(index);
      if (/\s$/.test(piece.text)) groups.push([]);
    });
    return groups.filter((group) => group.length);
  }, [pieces]);
  const root = useRef<HTMLSpanElement>(null),
    ink = useRef<HTMLSpanElement>(null),
    layout = useRef<Layout>(undefined),
    // The pen glides after the song's position instead of snapping to it.
    pen = useRef({ path: 0, at: 0, drawn: false }),
    redraw = useRef<() => void>(() => {}),
    fill = useRef<(time: number) => void>(() => {}),
    resetInk = useRef<() => void>(() => {}),
    latest = useRef(time === "live" ? -Infinity : time);
  const seed = line.start_ms % 997;
  useLayoutEffect(() => {
    const element = root.current,
      sheet = ink.current;
    if (!element || !sheet) return;
    const floating = element.closest<HTMLElement>(".gravity-word");
    const state = pen.current;
    const spans = [...element.querySelectorAll<HTMLElement>(".highlighter-piece")];
    const read = () => {
      const now = performance.now();
      const resized = !layout.current;
      const current = (layout.current ??= measure(element, spans, pieces, !!floating));
      if (latest.current === -Infinity && floating) {
        return () => setFloatingAnchors(floating, current, seed);
      }
      const target = pathAt(current, pieces, latest.current);
      const elapsed = state.at ? Math.min(100, now - state.at) : 1000 / 60;
      state.at = now;
      // A small easing window bridges consecutive words without delaying
      // held words. Seeking or replacing a layout still lands immediately.
      const finishing = latest.current === Infinity;
      const jump = target - state.path;
      state.path =
        !state.drawn || resized || jump < -1 || jump > current.em * 9
          ? target
          : state.path +
            jump * (1 - Math.exp(-elapsed / (finishing ? 32 : 18)));
      state.drawn = true;
      const moving = Math.abs(target - state.path) > 0.3;
      if (!moving) {
        state.path = target;
        state.at = 0;
      }
      return () => {
        if (floating) setFloatingAnchors(floating, current, seed);
        paint(sheet, current, pieces, state.path, latest.current, seed);
        if (moving) step();
      };
    };
    const step = () => batched(element, read);
    redraw.current = step;
    resetInk.current = () => {
      cancelBatched(element);
      if (floating) highlighterAnchors.delete(floating);
      if (sheet.hasChildNodes()) sheet.replaceChildren();
      state.path = 0;
      state.at = 0;
      state.drawn = false;
      if (floating) step();
    };
    // Rows move when the window or text size changes.
    const observer = new ResizeObserver(() => {
      layout.current = undefined;
      if (floating || latest.current !== -Infinity) step();
    });
    observer.observe(element);
    const moving = new MutationObserver(records => {
      // Unchanged syllables keep their transforms until the next resize.
      const motions = layout.current?.motions;
      if (motions) for (const record of records) motions.delete(record.target);
      if (latest.current !== -Infinity) step();
    });
    fill.current = pieceFill(spans, pieces);
    for (const piece of spans) {
      moving.observe(piece, { attributes: true, attributeFilter: ["style"] });
    }
    return () => {
      observer.disconnect();
      moving.disconnect();
      fill.current = () => {};
      if (floating) highlighterAnchors.delete(floating);
      cancelBatched(element);
      layout.current = undefined;
    };
  }, [pieces, seed, appleStyle]);
  const live = time === "live";
  useLayoutEffect(() => {
    if (!frames || !live) return;
    const update = (position: number) => {
      latest.current = position;
      fill.current(position);
      redraw.current();
    };
    frames.add(update);
    return () => { frames.delete(update); };
  }, [frames, live]);
  useLayoutEffect(() => {
    if (time === "live") return;
    latest.current = time;
    fill.current(time);
    // Upcoming floating words need an anchor before the pen arrives.
    if (time === -Infinity) resetInk.current();
    else redraw.current();
  }, [pieces, time, seed, appleStyle]);
  // Keep the marker's measurement box per syllable. The animator moves
  // letters inside it using the original vocal timing, before pen handoff.
  const content = useMemo(() => words.map((word) => {
    const last = word.at(-1)!;
    const trailing = /\s$/u.test(pieces[last].text);
    const early = word.some(index => pieces[index].sungEnd !== undefined);
    const timing = appleStyle && line.words.length
      ? appleWordTiming(word.map(index => line.words[index])) : undefined;
    return (
      <Fragment key={word[0]}>
        <span className="highlighter-word"
          data-word-start={timing?.ripple ? timing.start : undefined}
          data-word-end={timing?.ripple ? timing.end : undefined}>
          {word.map(index => {
            const piece = pieces[index];
            const source: AnimatedWord | undefined = line.words[index];
            const text = index === last ? piece.text.trimEnd() : piece.text;
            const letters = source && animatedLetters(source, text, timing);
            return <span key={index}
              className={`highlighter-piece lyric-syllable${letters?.length ? " emphasis" : ""}`}
              data-start={piece.start_ms} data-end={piece.sungEnd ?? piece.end_ms}
              data-letter-offset={source?.letterOffset} data-letter-count={source?.letterCount}
              data-sync-layer={early || undefined}>
              {letters?.length ? letters.map((letter, i) =>
                <span key={i} className="lyric-letter">{letter}</span>) : text}
            </span>;
          })}
        </span>
        {trailing ? " " : null}
      </Fragment>
    );
  }), [words, pieces, line, appleStyle]);
  return (
    <span className="highlighter-words" ref={root}>
      <span className="highlighter-ink" aria-hidden="true" ref={ink} />
      {content}
    </span>
  );
});
