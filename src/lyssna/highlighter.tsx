import { isHexColor } from "../color";
import { highlighterPieces, type Piece } from "./highlighter-timing";
import { attachInk } from "./highlighter-pen";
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

// Keep the marker's measurement box per syllable. Move letters inside it
// using the original vocal timing and only wrap between complete words.
function inkWords(pieces: Piece[], line: Line, appleStyle: boolean) {
  const words = [];
  let first = 0;
  let early = false;
  for (let last = 0; last < pieces.length; last++) {
    const trailing = /\s$/u.test(pieces[last].text);
    early ||= pieces[last].sungEnd !== undefined;
    if (!trailing && last + 1 < pieces.length) continue;
    const timing = appleStyle && line.words.length
      ? appleWordTiming(line.words.slice(first, last + 1)) : undefined;
    const syllables = [];
    for (let index = first; index <= last; index++) {
      const piece = pieces[index];
      const source: AnimatedWord | undefined = line.words[index];
      const text = index === last ? piece.text.trimEnd() : piece.text;
      const letters = source && animatedLetters(source, text, timing);
      syllables.push(<span key={index}
        className={`highlighter-piece lyric-syllable${letters?.length ? " emphasis" : ""}`}
        data-start={piece.start_ms} data-end={piece.sungEnd ?? piece.end_ms}
        data-letter-offset={source?.letterOffset} data-letter-count={source?.letterCount}
        data-sync-layer={early || undefined}>
        {letters?.length ? letters.map((letter, i) =>
          <span key={i} className="lyric-letter">{letter}</span>) : text}
      </span>);
    }
    words.push(
      <Fragment key={first}>
        <span className="highlighter-word"
          data-word-start={timing?.ripple ? timing.start : undefined}
          data-word-end={timing?.ripple ? timing.end : undefined}>
          {syllables}
        </span>
        {trailing ? " " : null}
      </Fragment>
    );
    first = last + 1;
    early = false;
  }
  return words;
}

export type InkFrames = Set<(time: number) => void>;

/** Active rows and floating words subscribe to the clock with "live".
 *  Resting rows use -Infinity before they start and Infinity after they finish. */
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
  const content = useMemo(() => inkWords(pieces, line, appleStyle), [pieces, line, appleStyle]);
  const root = useRef<HTMLSpanElement>(null);
  const ink = useRef<HTMLSpanElement>(null);
  const pen = useRef<ReturnType<typeof attachInk>>(undefined);
  const seed = line.start_ms % 997;
  useLayoutEffect(() => {
    if (!root.current || !ink.current) return;
    const marker = attachInk(root.current, ink.current, pieces, seed);
    pen.current = marker;
    return () => {
      marker.dispose();
      pen.current = undefined;
    };
  }, [pieces, seed, appleStyle]);
  useLayoutEffect(() => {
    const marker = pen.current;
    if (!marker) return;
    if (time !== "live") return marker.draw(time);
    if (!frames) return;
    frames.add(marker.draw);
    return () => { frames.delete(marker.draw); };
  }, [frames, time, pieces, seed, appleStyle]);
  return (
    <span className="highlighter-words" ref={root}>
      <span className="highlighter-ink" aria-hidden="true" ref={ink} />
      {content}
    </span>
  );
});
