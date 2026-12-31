import { preventDefault } from "../listen";
import { lyricDirection } from "./text-direction";
import { Fragment, memo, useMemo, type CSSProperties } from "react";
import { HighlighterWords, type InkFrames } from "./highlighter";
import { appleWordTiming, renderLyricWord } from "./lyric-word";
import { wordGroups } from "./word-groups";
import type { Line } from "./types";
import { headingArtists, singerInkWeight, type HeadingVoice } from "./voice-colors";

export const SectionHeading = memo(function SectionHeading({ line, blur, voices }: {
  line: Line; blur?: number; voices?: readonly HeadingVoice[];
}) {
  return <div className={`lyric-section${line.opposite ? " opposite" : ""}`}
    dir="auto" style={blur === undefined ? undefined : { "--blur": `${blur}px` } as CSSProperties}>
    <span className="rainbow-text">{line.section}{voices?.length ? " · " : ""}</span>
    {voices?.length ? headingArtists(voices).map(({ before, name, rgb }, index) => <Fragment key={index}>
      {before && <span className="rainbow-text">{before}</span>}
      <span className="lyric-section-voice rainbow-text" style={{ "--voice-rgb": rgb } as CSSProperties}>{name}</span>
    </Fragment>) : null}
  </div>;
});

/** One lyric line. Memoised: while a song plays only the lines whose role,
 *  blur or ink changes render again, not every word of every line. */
export const LyricRow = memo(function LyricRow({
  line,
  distantHeight,
  reviewIndex,
  action,
  playing,
  readOnly,
  past,
  blur,
  voiceGlow,
  voiceRgb,
  voiceRgbs,
  synced,
  highlighter,
  inkFrames,
  appleStyle,
  followingStart,
  time,
}: {
  line: Line;
  distantHeight?: number;
  reviewIndex?: number;
  action: {
    ref: (element: HTMLElement | null) => void;
    click: () => void;
  };
  playing: boolean;
  readOnly?: boolean;
  past: boolean;
  blur: number;
  voiceGlow: 1 | "var(--voice-fade)" | undefined;
  voiceRgb?: string;
  voiceRgbs?: readonly string[];
  synced: boolean;
  highlighter: boolean;
  inkFrames?: InkFrames;
  appleStyle: boolean;
  followingStart?: number;
  time: number | "live";
}) {
  const Element = readOnly ? "div" : "button";
  const inkWeight = useMemo(() => voiceRgb && singerInkWeight(voiceRgb), [voiceRgb]);
  return (
    <Element
      ref={action.ref}
      dir={lyricDirection(line.text, line.direction)}
      className={`lyric-line ${playing ? "active" : ""} ${line.background ? "background-vocal" : ""} ${line.opposite ? "opposite" : ""} ${past ? "past" : ""}`}
      data-voice-glow={voiceGlow !== undefined || undefined}
      data-voice-color={voiceRgb ? "" : undefined}
      data-lyric-distant={distantHeight !== undefined || undefined}
      style={{
        height: distantHeight || undefined,
        boxSizing: "border-box",
        overflow: distantHeight ? "hidden" : undefined,
        "--blur": `${blur}px`,
        "--voice-rgb": voiceRgb,
        "--voice-ink-weight": inkWeight,
        "--voice-presence": voiceGlow === 1 ? 1 : undefined,
      } as CSSProperties}
      onClick={readOnly ? undefined : action.click}
      disabled={readOnly ? undefined : !synced && reviewIndex === undefined}
      aria-disabled={readOnly ? undefined : !synced || undefined}
      data-line-start={synced ? line.start_ms : undefined}
      data-line-end={synced ? line.end_ms : undefined}
      data-review-line={reviewIndex}
      // Clicking seeks without taking focus, so Space stays with play and
      // pause.
      onMouseDown={readOnly ? undefined : preventDefault}
    >
      <span className="lyric-main" style={voiceGlow === "var(--voice-fade)"
        ? { "--voice-presence": voiceGlow } as CSSProperties : undefined}>
        {distantHeight !== undefined ? <span className="lyric-plain">{line.text}</span> : highlighter ? (
          <HighlighterWords line={line} time={time} frames={inkFrames} followingStart={followingStart} appleStyle={appleStyle} />
        ) : (
          <LyricWords line={line} appleStyle={appleStyle} voiceRgbs={voiceRgbs} reviewQuotes={reviewIndex !== undefined} />
        )}
      </span>
      {line.reading && (
        <span className="lyric-romanization sung" dir="auto">
          {distantHeight !== undefined ? line.reading.text : <LyricWords line={line.reading} appleStyle={appleStyle} />}
        </span>
      )}
      {line.translatedLine && (
        <span className="lyric-translation sung" dir="auto">
          {distantHeight !== undefined ? line.translatedLine.text : <LyricWords line={line.translatedLine} appleStyle={appleStyle} />}
        </span>
      )}
    </Element>
  );
});

const LyricWords = memo(function LyricWords({ line, appleStyle, reviewQuotes, voiceRgbs }: {
  line: Line;
  appleStyle: boolean;
  reviewQuotes?: boolean;
  voiceRgbs?: readonly string[];
}) {
  if (!line.words.length)
    return <span className="lyric-plain">{line.text.split(/(\s+)/u).map((part, index) => part.trim()
      ? <span className={reviewQuotes ? "review-plain-word" : undefined} key={index}>{part}</span> : part)}</span>;

  const boxes = [];
  for (const group of wordGroups(line.words)) {
    const timing = appleStyle ? appleWordTiming(group) : undefined;
    // A hyphenated run may wrap between boxes. Keep the offsets and
    // animation timing of the entire word on both sides of the break.
    let offset = 0;
    for (let end = 1; end <= group.length; end++) {
      if (end < group.length && !/[-‐]$/u.test(group[end - 1].text)) continue;
      const words = !offset && end === group.length ? group : group.slice(offset, end);
      boxes.push(renderLyricWord(words, boxes.length, voiceRgbs, timing, offset, group.length));
      offset = end;
    }
  }
  return boxes;
});
