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
  reduceMotion?: boolean;
  songVoices?: LineVoice[];
  captions: boolean;
  compact: boolean;
  showSections: boolean;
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

interface CachedRow {
  props: RowProps;
  dots?: number;
  node: ReactElement;
}

/** A new renderer owns each layout. Keep just the latest fragment per line,
 * including headings and countdowns, so unchanged rows skip reconciliation. */
export function createLyricRows({
  lyrics, ends, gaps, waiting, countdown, rightToLeft, reduceMotion, songVoices,
  captions, compact, showSections, reviewQuotes, lineActions, highlighter, inkFrames, appleStyle, markerStarts,
}: Layout) {
  const rows: CachedRow[] = [];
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
    return <>
      {waitingDots(gaps?.intro)}
      {lyrics.lines.map((line, index) => {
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
        // NPV uses the same focus transition at 1/1.6 of the page's text size.
        const blur = !lyrics.synced || captions || playing ? 0 : lineBlur(distance) * (compact ? 0.625 : 1);
        const distantHeight = !playing && !sung && distance > 2 && !voiceGlow ? measured : undefined;
        // The pen finishes at the singer's pace even after the next line takes over.
        const time = !highlighter ? 0 : playing || sung ? "live" : rowTime >= line.start_ms ? Infinity : -Infinity;
        const before = gaps?.before[index];
        const after = gaps?.after[index];
        const dots = before?.start === gapStart || after?.start === gapStart ? gapStart : undefined;
        const cached = rows[index];
        const last = cached?.props;
        if (last && last.playing === playing && last.past === past && last.blur === blur &&
            last.voiceGlow === voiceGlow && last.time === time && last.distantHeight === distantHeight &&
            cached.dots === dots) return cached.node;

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
            synced={lyrics.synced}
            highlighter={highlighter}
            inkFrames={inkFrames}
            appleStyle={appleStyle}
            followingStart={markerStarts?.[index]}
            time={time}
          />
        );
        const node = (
          <Fragment key={`${line.start_ms}-${index}`}>
            {waitingDots(before)}
            {showSections && line.section && <SectionHeading line={line} blur={blur} voices={voice?.headingVoices} />}
            {row}
            {waitingDots(after)}
          </Fragment>
        );
        rows[index] = { props: row.props, dots, node };
        return node;
      })}
    </>;
  };
}
