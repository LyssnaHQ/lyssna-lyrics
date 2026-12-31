import { Fragment, type ComponentProps, type ReactElement, type RefObject } from "react";
import type { placeGaps } from "./lyric-timeline";
import type { Lyrics } from "./types";
import type { LineVoice } from "./voice-colors";
import { LyricCountdown, type CountdownClock } from "./lyric-countdown";
import { lineBlur, type VocalGap } from "./lyric-motion";
import { LyricRow, SectionHeading } from "./lyric-row";

type RowProps = ComponentProps<typeof LyricRow>;

interface Layout {
  lyrics: Lyrics;
  ends: number[];
  gaps: ReturnType<typeof placeGaps>;
  waiting: RefObject<HTMLDivElement | null>;
  countdown: CountdownClock;
  rightToLeft: boolean;
  textBlur: boolean;
  reduceMotion?: boolean;
  songVoices?: LineVoice[];
  captions: boolean;
  compact: boolean;
  showSections: boolean;
  pinSections: boolean;
  reviewQuotes: boolean;
  lineActions: RowProps["action"][];
  highlighter: boolean;
  inkFrames: RowProps["inkFrames"];
  appleStyle: boolean;
  markerStarts?: (number | undefined)[];
}

interface Playback {
  distant: readonly (number | undefined)[] | null | undefined;
  provisional: boolean;
  rowTime: number;
  scrollBoundary: number;
  active: number[];
  primary: number;
  gapStart?: number;
  voiceLead: number;
  voiceTime: number;
  fading: number[];
}

const linesPerBlock = 32;

/** A new renderer owns each layout. Keep just the latest fragment per line,
 * including headings and countdowns, so unchanged rows skip reconciliation. */
export function createLyricRows({
  lyrics, ends, gaps, waiting, countdown, rightToLeft, textBlur, reduceMotion, songVoices,
  captions, compact, showSections, pinSections, reviewQuotes, lineActions, highlighter, inkFrames, appleStyle, markerStarts,
}: Layout) {
  const { lines, synced } = lyrics;
  // The Now Playing card uses 1/1.6 of the page's text size.
  const blurScale = !textBlur || !synced || captions ? 0 : compact ? 0.625 : 1;
  const rows: RowProps[] = [];
  const blocks: ReactElement[][] = [];
  let headings: Map<number, ReactElement> | undefined;
  let previous: { rows: ReactElement; pinned?: ReactElement[] } | undefined;
  let previousGap: number | undefined;
  return ({
    distant, provisional, rowTime, scrollBoundary, active, primary, gapStart, voiceLead, voiceTime, fading,
  }: Playback) => {
    const waitingDots = (item?: VocalGap) => {
      if (!item) return null;
      const visible = gapStart === item.start;
      return (
        <LyricCountdown
          key={item.start}
          ref={visible ? waiting : undefined}
          gap={item}
          rightToLeft={rightToLeft}
          clock={countdown}
          reduceMotion={reduceMotion}
          visible={visible}
        />
      );
    };
    // activeLines returns indices in display order, including overlaps.
    let cursor = 0;
    let changedBlock = -1;
    const sameGap = gapStart === previousGap;
    // Only the gaps that just opened or closed need a new countdown.
    const toggled = (gap?: VocalGap) => gap && (gap.start === gapStart || gap.start === previousGap);
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const end = ends[index];
      const sung = rowTime >= line.start_ms && rowTime < end;
      const voice = songVoices?.[index];
      // Early scroll can move ahead while the current singer is still finishing.
      const voiceActive = !!voice?.lineRgb && sung;
      const entering = !!voice?.lineRgb && voiceLead > 0 && (line.words.length > 0 || highlighter) &&
        voiceTime >= line.start_ms - voiceLead && rowTime < line.start_ms;
      const voiceGlow = voiceActive || entering ? 1 : fading.length && fading.includes(index) ? "var(--voice-fade)" : undefined;
      const current = active[cursor] === index;
      if (current) cursor++;
      const playing = current || voiceActive;
      const distance = Math.abs(index - primary);
      // Until visibility is known, build only the opening window. The
      // first row is also the reference for font and layout changes.
      const measured = distant === null
        ? index > 0 && distance > (provisional ? 4 : 8) ? 0 : undefined
        : distant?.[index];
      const past = !playing && scrollBoundary >= end;
      const blur = !blurScale || playing ? 0 : lineBlur(distance) * blurScale;
      const distantHeight = !playing && !sung && distance > 2 && !voiceGlow ? measured : undefined;
      // The pen finishes at the singer's pace even after the next line takes over.
      const time = !highlighter ? 0 : playing || sung ? "live" : rowTime >= line.start_ms ? Infinity : -Infinity;
      const last = rows[index];
      if (last && last.playing === playing && last.past === past && last.blur === blur &&
          last.voiceGlow === voiceGlow && last.time === time && last.distantHeight === distantHeight &&
          (sameGap || (!toggled(gaps?.before[index]) && !toggled(gaps?.after[index])))) continue;

      const row = (
        <LyricRow
          line={line}
          distantHeight={distantHeight}
          reviewIndex={reviewQuotes ? index : undefined}
          action={lineActions[index]}
          playing={playing}
          readOnly={captions}
          past={past}
          blur={blur}
          voiceGlow={voiceGlow}
          voiceRgb={voice?.lineRgb}
          voiceRgbs={voice?.voiceRgbs}
          synced={synced}
          highlighter={highlighter}
          inkFrames={inkFrames}
          appleStyle={appleStyle}
          followingStart={markerStarts?.[index]}
          time={time}
        />
      );
      // Both layers render the same heading, so its blur transition starts
      // with the lyric even before scrolling reveals the pinned copy.
      const heading = showSections && line.section
        ? <SectionHeading key={`section-${index}`} line={line} blur={blur} voices={voice?.headingVoices} />
        : null;
      if (heading && pinSections) (headings ??= new Map()).set(index, heading);
      const node = (
        <Fragment key={`${line.start_ms}-${index}`}>
          {waitingDots(gaps?.before[index])}
          {heading}
          {row}
          {waitingDots(gaps?.after[index])}
        </Fragment>
      );
      rows[index] = row.props;

      // React can skip a whole group when its children haven't changed.
      // Copy on the first edit so a previous render keeps its own arrays.
      const block = Math.floor(index / linesPerBlock);
      if (changedBlock !== block) {
        blocks[block] = blocks[block]?.slice() ?? [];
        changedBlock = block;
      }
      blocks[block][index % linesPerBlock] = node;
    }
    // The intro can change even when no line changes.
    if (changedBlock < 0 && previous && sameGap) return previous;
    previousGap = gapStart;
    previous = { rows: <>{waitingDots(gaps?.intro)}{blocks.slice()}</>, pinned: headings && [...headings.values()] };
    return previous;
  };
}
