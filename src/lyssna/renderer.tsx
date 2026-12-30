import { lyricDirection, rightToLeftSong } from "./text-direction";
import { drawPinnedHeadings } from "./pinned-sections";
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Music2 } from "lucide-react";
import { LyricAnimator, lyricEntryLead } from "./lyric-animator";
import { useBlurDiagnostics } from "./blur-diagnostics";
import { presetOf } from "./animator-tuning";
import { frameDue } from "./frame-cap";
import { HighlighterWords, markerColour, nextMarkerStarts, type InkFrames } from "./highlighter";
import { LyricCountdown } from "./lyric-countdown";
import { OverlayScrollbar } from "../overlay-scrollbar";
import { appleWordTiming, LyricWord } from "./lyric-word";
import { rainbowMode, watchLyricRows } from "./rainbow-text";
import { engineLines, glideScroll, GLIDE_MS, lineBlur, stepScroll, tuneMotion, vocalEnd, vocalGap, vocalGaps, wordGroups, type ScrollSpring, type VocalGap } from "./lyric-motion";
import type { Line, Lyrics, Word } from "./types";
import { defaults, type Settings } from "../settings";
import { LyricCredits } from "../credits";
import type { PositionFrame } from "../playback";
import { headingArtists, resolveSongVoices, singerInkWeight, type HeadingVoice } from "./voice-colors";

export function activeLines(
  lines: { start_ms: number; end_ms: number; words?: Word[] }[],
  time: number,
): number[] {
  const engine = engineLines(lines);
  if (engine) return Array.from(engine.activeLines(time));
  return lines.flatMap((line, index) =>
    line.start_ms <= time && time < vocalEnd(line)
      ? [index]
      : [],
  );
}
/**
 * Whether the last lead line sits on the right, so credits can follow the
 * last singer. Duet lines sit right unless the sides are mirrored by Flip
 * duet sides or Right align lyrics.
 */
export function endsOnRight(
  lines: { background: boolean; opposite: boolean }[],
  mirrored: boolean,
): boolean {
  const last = lines.filter((line) => !line.background).at(-1);
  return !!last && last.opposite !== mirrored;
}

export function WriterCredits({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <p className="writer-credits">
      <span className="credit-label rainbow-text">Written by</span>{" "}
      <span className="credit-names rainbow-text">{names.join(", ")}</span>
    </p>
  );
}

/** Spicy Lyrics resumes following this long after the last scroll. */
const BROWSE_COOLDOWN_MS = 750;
const SEEK_JUMP_MS = 1_500;
const LINE_SEEK_SETTLE_MS = 750;
const VOICE_FADE_MS = 500;
// Register in the owning document so the transition also works in Spotify's
// shadow root and in the separate lyrics popout.
const glowDocuments = new WeakSet<Document>();
function registerPlaybackGlow(doc: Document) {
  if (glowDocuments.has(doc)) return;
  const css = doc.defaultView?.CSS;
  if (!css?.registerProperty) return;
  try {
    css.registerProperty({ name: "--lyssna-playback-glow", syntax: "<number>", inherits: true, initialValue: "1" });
  } catch (error) {
    // Reloading the plugin can leave the property registered.
    if ((error as Error).name !== "InvalidModificationError") throw error;
  }
  glowDocuments.add(doc);
}

// Line classes and scroll targets only change at vocal boundaries. Keep
// the continuous clock for the animator, highlighter, dots and voice fades.
function lineClock(boundaries: number[], time: number) {
  let low = 0, high = boundaries.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (boundaries[mid] <= time) low = mid + 1;
    else high = mid;
  }
  return boundaries[low - 1] ?? -Infinity;
}

export function LyricsDisplay({
  lyrics,
  positionMs,
  frameConsumer,
  offset = 0,
  provisional = false,
  playing,
  settings,
  onSeek,
  pinSections = false,
  compact = false,
  captions = false,
  writers = [],
  upNext,
  syncPrompt,
  reviewQuotes = false,
  followCue,
}: {
  lyrics: Lyrics;
  positionMs: number;
  frameConsumer?: PositionFrame;
  offset?: number;
  provisional?: boolean;
  playing: boolean;
  settings: Settings;
  onSeek?: (ms: number) => number;
  pinSections?: boolean;
  compact?: boolean;
  captions?: boolean;
  writers?: string[];
  /** Sits beside the credits at the end of the lyrics. */
  upNext?: ReactNode;
  syncPrompt?: ReactNode;
  reviewQuotes?: boolean;
  followCue?: object;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroll.current) return watchLyricRows(scroll.current, settings.lyrics_rainbow);
  }, [lyrics, settings.lyrics_rainbow, settings.lyrics_highlighter, settings.lyrics_animator, settings.lyrics_simple,
    settings.lyric_size, settings.lyric_font, settings.lyrics_font_enabled, settings.lyrics_right_align,
    settings.lyrics_flip_duet, settings.lyrics_wide_duet, settings.lyrics_section_display, settings.lyrics_pinned_footer]);
  const showSections = settings.lyrics_section_display === "on" && !captions;
  const showSingerColors = settings.lyrics_section_display !== "off" && !captions;
  const songVoices = useMemo(() => showSingerColors && lyrics.lines.some(line => line.section)
    ? resolveSongVoices(lyrics.lines) : undefined, [lyrics.lines, showSingerColors]);
  const scrollingWriters = useRef<HTMLDivElement>(null);
  const leadSpace = useRef<HTMLDivElement>(null);
  const footerSpace = useRef<HTMLDivElement>(null);
  const pinnedFooter = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const [returnDirection, setReturnDirection] = useState<"up" | "down">("down");
  const footerMode = captions ? "off" : settings.lyrics_pinned_footer ?? defaults.lyrics_pinned_footer;
  const centerShortLyrics = !compact && !captions;
  const measureFooterSpace = (centerShortLyrics || footerMode !== "off") && !lyrics.instrumental && lyrics.lines.length > 0;
  useLayoutEffect(() => {
    const lead = leadSpace.current;
    const space = footerSpace.current;
    const pinned = pinnedFooter.current;
    const credits = pinned ?? space?.previousElementSibling;
    if (!measureFooterSpace || !lead || !space || !credits) return;
    // Equal and opposite margins move the rows without changing the measured
    // flex remainder. At zero remainder the normal playback lead takes over.
    const observer = new ResizeObserver(() => {
      const gap = space.offsetHeight;
      let shift = 0;
      if (centerShortLyrics && gap > 0) {
        const first = lead.parentElement?.querySelector('.lyric-section, .lyric-line, .lyric-wait:not([aria-hidden="true"])');
        const style = first && getComputedStyle(first);
        const top = style ? parseFloat(style.marginTop) + parseFloat(style.paddingTop) : 0;
        const bottom = parseFloat(getComputedStyle(credits).paddingBottom);
        const above = lead.offsetHeight + top;
        const below = gap + bottom;
        shift = Math.min(gap, (below - above) / 2);
      }
      lead.style.marginBottom = shift ? `${shift}px` : "";
      space.style.marginTop = shift ? `${-shift}px` : "";
      if (pinned) pinned.style.translate = gap > 0 ? `0 ${shift - gap}px` : "";
    });
    observer.observe(space);
    observer.observe(lead);
    observer.observe(credits, { box: "border-box" });
    return () => {
      observer.disconnect();
      lead.style.removeProperty("margin-bottom");
      space.style.removeProperty("margin-top");
      pinned?.style.removeProperty("translate");
    };
  }, [measureFooterSpace, centerShortLyrics, footerMode, lyrics, showSections]);
  const writerNames = lyrics.songwriters?.length ? lyrics.songwriters : writers;
  const hasScrollingWriters = footerMode === "no_writers" && writerNames.length > 0;
  const writerCredits = <WriterCredits names={writerNames} />;
  const footer = useMemo(() => <div className={upNext ? "lyric-credits-row" : undefined}>
    <LyricCredits lyrics={lyrics} expanded>
      {syncPrompt}
    </LyricCredits>
    {upNext}
  </div>, [lyrics, syncPrompt, upNext]);
  useLayoutEffect(() => {
    const container = scroll.current;
    const credits = scrollingWriters.current;
    if (!hasScrollingWriters || !container || !credits) return;
    // Reveal the writers through the bottom fade even when the lyrics never scroll.
    const observer = new IntersectionObserver(([entry]) => {
      container.toggleAttribute("data-writers-visible", entry.intersectionRatio >= 1);
    }, { root: container, threshold: 1 });
    observer.observe(credits);
    return () => {
      observer.disconnect();
      container.removeAttribute("data-writers-visible");
    };
  }, [hasScrollingWriters, lyrics.instrumental]);
  // As in Spicy Lyrics, browsing ends on its own once the user stops
  // scrolling with the current lyric still on screen; scrolled away from
  // it, browsing stays until they return or select a lyric.
  const glide = useRef<{ from: number; start: number }>(undefined);
  const browsedAt = useRef(0);
  const browse = useCallback(() => {
    glide.current = undefined;
    browsedAt.current = performance.now();
    setFollowing(false);
  }, []);
  const lines = useRef<(HTMLElement | null)[]>([]);
  const [pausedLine, setPausedLine] = useState<{ line: Line; index: number; from: number; target: number }>();
  const lineSeekUntil = useRef(0);
  const transport = useRef({ playing, positionMs, onSeek });
  transport.current = { playing, positionMs, onSeek };
  const selected = !playing && pausedLine && lyrics.lines[pausedLine.index] === pausedLine.line &&
    (positionMs === pausedLine.from || Math.abs(positionMs - pausedLine.target) <= 25) ? pausedLine.index : undefined;
  const cueLine = selected === undefined ? undefined : lyrics.lines[selected];
  // The player seeks to the line start. Keep its lyrics unsung until playback resumes.
  const lyricTime = cueLine ? cueLine.start_ms - 1 : positionMs;
  useEffect(() => {
    if (pausedLine && selected === undefined) setPausedLine(undefined);
  }, [pausedLine, selected]);
  // Clock frames must not replace each button's native click listener or ref.
  const lineActions = useMemo(
    () =>
      lyrics.lines.map((line, index) => ({
        ref: (element: HTMLElement | null) => {
          lines.current[index] = element;
        },
        click: () => {
          const { playing, positionMs, onSeek } = transport.current;
          if (lyrics.synced && onSeek) {
            lineSeekUntil.current = performance.now() + LINE_SEEK_SETTLE_MS;
            const target = onSeek(line.start_ms);
            const row = lines.current[index];
            if (row) animator.current?.revealWords(line.start_ms, row);
            if (!playing) setPausedLine({ line, index, from: positionMs, target });
            setFollowing(true);
          }
        },
      })),
    [lyrics],
  );
  const spring = useRef<ScrollSpring>({ position: 0, velocity: 0, target: 0 });
  // Consume only the next scroll event from a spring write. Reading scrollTop
  // there can synchronously lay out the lyrics while their styles are dirty.
  const writtenTop = useRef<number>(undefined);
  const reflow = useRef<((shift: number, refreshed?: boolean) => void) | undefined>(undefined);
  const heldEnd = useRef<{ top: number; gap: number } | null>(null);
  /** The credits are in view at the scroll's target, so they hold. */
  const holdEnd = useRef(false);
  const scrollBounds = useRef<{ end: number; creditsTop: number; beforeCredits: HTMLElement | null }>(undefined);
  // Where held credits rest, noted wherever the scroll settles (not only
  // at the very end: the current line can hold the scroll above it), so
  // the first frames of the dots opening are corrected too. A scroll event
  // notes it only when none is known, and a spot the scroll still sits on
  // is kept, or growth read before it is corrected would be taken as rest.
  const noteHeldRest = (container: HTMLElement, settled: boolean, measuredTop?: number) => {
    const bounds = scrollBounds.current;
    const above = bounds?.beforeCredits;
    if (!holdEnd.current || !above || !bounds) {
      heldEnd.current = null;
      return;
    }
    const top = measuredTop ?? container.scrollTop;
    // Re-checked as the scroll moves: pinned credits left behind by a
    // scroll back up were drawn over the lines below them.
    const rest = heldEnd.current;
    const anchored = !!rest && Math.abs(top - rest.top) < 2;
    const visible = anchored || bounds.creditsTop <= top + 2;
    container.toggleAttribute("data-hold-end", visible);
    if (!visible) {
      heldEnd.current = null;
      return;
    }
    const held = heldEnd.current;
    if (held && (!settled || Math.abs(top - held.top) < 0.5))
      return;
    const viewport = container.getBoundingClientRect();
    const scale = viewport.height / container.clientHeight || 1;
    heldEnd.current = {
      top,
      gap: (viewport.bottom - above.getBoundingClientRect().bottom) / scale,
    };
  };
  const waiting = useRef<HTMLDivElement>(null);
  const countdown = useRef<((time: number) => void) | undefined>(undefined);
  const placedCue = useRef<object>(undefined);
  const placingCue = !!followCue && placedCue.current !== followCue;
  // Early scroll follows the line about to be sung independently of the animation.
  const scrollLead = !placingCue && playing && settings.lyrics_early_scroll
    ? (settings.lyrics_early_scroll_ms ?? 200) : 0;
  const scrollTime = lyricTime + scrollLead;
  const scrollClock = useRef({ lyrics, position: positionMs, time: scrollTime });
  const previousScroll = scrollClock.current;
  const rewindMs = previousScroll.position - positionMs;
  // Keep the last scroll target through a short rewind. The word animation still uses lyricTime.
  const holdScroll = lyrics.synced && following && selected === undefined && !placingCue &&
    previousScroll.lyrics === lyrics && rewindMs > 0 && rewindMs <= SEEK_JUMP_MS &&
    performance.now() >= lineSeekUntil.current;
  const followPosition = holdScroll ? previousScroll.position : positionMs;
  const followTime = holdScroll ? previousScroll.time : scrollTime;
  useLayoutEffect(() => {
    scrollClock.current = { lyrics, position: followPosition, time: followTime };
  }, [lyrics, followPosition, followTime]);
  const rightToLeft = useMemo(() => rightToLeftSong(lyrics.lines), [lyrics.lines]);
  const { ends, boundaries, lastEnd, hasDuet } = useMemo(() => {
    const ends = lyrics.lines.map(vocalEnd);
    // The intro countdown starts at zero, before the first vocal boundary.
    const boundaries = lyrics.lines.flatMap((line, i) => [line.start_ms, line.end_ms, ends[i]]);
    boundaries.push(0);
    boundaries.sort((a, b) => a - b);
    return { ends, boundaries, lastEnd: Math.max(...ends), hasDuet: lyrics.lines.some(line => line.opposite) };
  }, [lyrics.lines]);
  const scrollBoundary = lineClock(boundaries, scrollTime);
  const followBoundary = lineClock(boundaries, followPosition);
  const gap = useMemo(() => lyrics.synced && selected === undefined
    ? vocalGap(lyrics.lines, followBoundary) : undefined, [lyrics, selected, followBoundary]);
  const scrollGap = !placingCue && gap && lyrics.lines.some((line) => !line.background && line.start_ms === gap.end) ? gap : undefined;
  const { gapsAfterLine, gapsBeforeHeading } = useMemo(() => {
    const sectionStarts = new Map<number, number>();
    if (showSections) lyrics.lines.forEach((line, index) => {
      if (line.section && !sectionStarts.has(line.start_ms)) sectionStarts.set(line.start_ms, index);
    });
    const gapsAfterLine = new Map<number, VocalGap>();
    const gapsBeforeHeading = new Map<number, VocalGap>();
    for (const item of vocalGaps(lyrics.lines)) {
      const heading = sectionStarts.get(item.end);
      // The opening countdown sits above the first section heading.
      if (item.after === -1 || heading === undefined) gapsAfterLine.set(item.after, item);
      else gapsBeforeHeading.set(heading, item);
    }
    return { gapsAfterLine, gapsBeforeHeading };
  }, [lyrics.lines, showSections]);
  const active = useMemo(() => activeLines(lyrics.lines, scrollBoundary), [lyrics.lines, scrollBoundary]);
  // Keep the lead as the visual focus even when scrolling towards a backing vocal.
  const leadBoundary = lineClock(boundaries, followTime);
  const latestLead = useMemo(() => lyrics.lines.reduce<number | undefined>((latest, line, index) => {
    if (line.background || line.start_ms > leadBoundary) return latest;
    return latest === undefined || line.start_ms >= lyrics.lines[latest].start_ms ? index : latest;
  }, undefined), [lyrics.lines, leadBoundary]);
  const cueLineIndex = placingCue ? active.findLast(index => !lyrics.lines[index].background) ?? active.at(-1) : undefined;
  const followActive = useMemo(() => holdScroll ? activeLines(lyrics.lines, leadBoundary) : active,
    [holdScroll, lyrics.lines, leadBoundary, active]);
  const primary = selected ?? cueLineIndex ?? latestLead
    ?? (captions ? followActive.at(-1) : undefined)
    ?? Math.max(0, lyrics.lines.findIndex((line) => !line.background));
  const pinnedLayer = useRef<HTMLDivElement>(null);
  const sections = useMemo(() => pinSections && showSections
    ? lyrics.lines.flatMap((line, index) => line.section ? [index] : [])
    : [], [pinSections, showSections, lyrics.lines]);
  const sungSection = useRef(-1);
  if (sections.length && lyrics.synced) {
    const reached = gap && lyrics.lines[gap.after + 1]?.section ? Math.max(primary, gap.after + 1) : primary;
    // Overlapping vocals keep the earlier section active until they finish.
    const unfinished = cueLine ? -1 : lyrics.lines.findIndex((line, i) =>
      i < reached && line.start_ms <= lyricTime && lyricTime < ends[i]);
    sungSection.current = sections.findLastIndex(i => i <= (unfinished < 0 ? reached : unfinished));
  } else sungSection.current = -1;
  const drawPinned = useCallback(() => {
    if (scroll.current && pinnedLayer.current)
      drawPinnedHeadings(scroll.current, pinnedLayer.current, sungSection.current);
  }, []);
  useLayoutEffect(drawPinned);
  useLayoutEffect(() => {
    const container = scroll.current;
    const layer = pinnedLayer.current;
    if (!container || !layer) return;
    const observer = new ResizeObserver(drawPinned);
    observer.observe(container);
    for (const copy of layer.children) observer.observe(copy);
    return () => {
      observer.disconnect();
      container.style.removeProperty("--section-room");
      for (const row of container.querySelectorAll("[data-pinned]")) row.removeAttribute("data-pinned");
    };
  }, [sections, drawPinned]);
  const backing = useMemo(() => {
    const indices = followActive.filter(index => index > primary && lyrics.lines[index].background);
    return indices.length ? indices : undefined;
  }, [followActive, primary, lyrics.lines]);
  const firstLead = followActive.find(index => !lyrics.lines[index].background);
  // Hold the furthest backing position until the lead catches up. A finished
  // harmony must not pull the view back to the previous singer.
  const backingFloor = useRef<number>(undefined);
  useBlurDiagnostics(scroll, lines, { lyrics, settings, primary, positionMs, playing, following, compact, captions });
  useEffect(() => {
    setFollowing(true);
  }, [lyrics]);
  // A restart, Previous or seek moves song time far in one step. Lyrics then
  // slide straight there instead of springing through the whole song.
  const lastPosition = useRef(lyricTime),
    jumped = useRef(false);
  const positionJumped = Math.abs(lyricTime - lastPosition.current) > SEEK_JUMP_MS;
  // A seek can leave the same lead line selected, especially during an instrumental gap.
  const snapSeeks = captions || (compact && settings.lyrics_compact_snap !== false);
  const instantSeek = snapSeeks && positionJumped;
  if (positionJumped) jumped.current = true;
  lastPosition.current = lyricTime;
  const animator = useRef<LyricAnimator>(undefined);
  // New springs pick up the animator preset's curves and tuning.
  const tuning = useMemo(() => JSON.stringify(settings.lyrics_animator ?? {}), [settings.lyrics_animator]);
  const preset = presetOf(settings.lyrics_animator);
  const appleStyle = preset === "AppleStyle" && lyrics.synced && !settings.lyrics_simple;
  useLayoutEffect(() => {
    tuneMotion(JSON.parse(tuning));
    if (songVoices && scroll.current) registerPlaybackGlow(scroll.current.ownerDocument);
    const instance = new LyricAnimator(
      lyrics,
      (index) => lines.current[index] ?? null,
      !!settings.reduce_motion,
      !!settings.lyrics_simple,
      scroll.current?.ownerDocument.defaultView ?? window,
      1,
      !!settings.lyrics_highlighter && lyrics.synced,
      appleStyle,
    );
    animator.current = instance;
    return instance.attachClock(scroll.current);
  }, [lyrics, settings.reduce_motion, settings.lyrics_simple, settings.lyrics_highlighter, settings.lyrics_rainbow, songVoices, tuning, appleStyle]);
  useLayoutEffect(() => {
    if (!lyrics.synced) return animator.current?.syncWordVisibility(lyricTime);
    if (positionJumped || cueLine) animator.current?.reset();
    animator.current?.update(lyricTime, playing);
  }, [lyricTime, playing, cueLine, lyrics, settings.reduce_motion, settings.lyrics_simple, settings.lyrics_highlighter, settings.lyrics_rainbow, songVoices, tuning, appleStyle]);
  // Romanization, translations or a word filter change only the words: the
  // view stays on the current line instead of sliding to where it rewraps.
  const timing = useMemo(
    () => lyrics.lines.map((line) => line.start_ms).join(","),
    [lyrics],
  );
  // The first placement, as the page opens or an effect switches, lands on
  // the current line at once rather than sliding up from the top.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!followCue) return;
    placed.current = false;
    setFollowing(true);
  }, [followCue]);
  const wording = useRef({
    lyrics,
    timing,
    translations: settings.lyrics_translations,
    showSections,
  });
  useLayoutEffect(() => {
    const before = wording.current;
    let reworded =
      before.timing === timing &&
      (before.lyrics !== lyrics ||
        before.translations !== settings.lyrics_translations ||
        before.showSections !== showSections);
    wording.current = {
      lyrics,
      timing,
      translations: settings.lyrics_translations,
      showSections,
    };
    const container = scroll.current,
      line = (scrollGap && waiting.current) || lines.current[primary];
    const allowBacking = following && selected === undefined && !placingCue && !scrollGap && lyrics.synced;
    if (!allowBacking || jumped.current || before.lyrics !== lyrics || !container || !line)
      backingFloor.current = undefined;
    const harmonies = allowBacking && backing ? backing.map(index => lines.current[index]) : [];
    const protectedLead = firstLead === undefined ? null : lines.current[firstLead];
    if (!container || !line || !lyrics.synced) {
      spring.current.velocity = 0;
      scrollBounds.current = undefined;
      holdEnd.current = false;
      heldEnd.current = null;
      container?.removeAttribute("data-hold-end");
      return;
    }
    const view = container.ownerDocument.defaultView ?? window;
    let frame = 0,
      placementFrame = 0,
      last = performance.now();
    writtenTop.current = undefined;
    spring.current.position = container.scrollTop;
    // Assigning scrollTop can flush pending lyric styles, even when the
    // spring has not moved far enough to reach another display pixel.
    const pixelRatio = view.devicePixelRatio || 1;
    let lastPixel: number | undefined;
    const scrollToPosition = (position: number, final = false) => {
      const pixel = Math.round(position * pixelRatio);
      if (final || pixel !== lastPixel) {
        container.scrollTop = position;
        writtenTop.current = pixel / pixelRatio;
      }
      lastPixel = pixel;
    };
    const tick = () => {
      const time = performance.now();
      frame = 0;
      if (!frameDue(last, time)) {
        frame = view.requestAnimationFrame(tick);
        return;
      }
      const motion = spring.current,
        slide = glide.current;
      if (slide) {
        const elapsed = time - slide.start;
        motion.position = glideScroll(
          slide.from,
          motion.target,
          elapsed,
        );
        scrollToPosition(motion.position, elapsed >= GLIDE_MS);
        motion.velocity = 0;
        last = time;
        if (elapsed < GLIDE_MS) frame = view.requestAnimationFrame(tick);
        else {
          glide.current = undefined;
          noteHeldRest(container, true);
        }
        return;
      }
      stepScroll(
        motion,
        Math.min(0.064, Math.max(0, (time - last) / 1000)),
      );
      last = time;
      if (
        Math.abs(motion.position - motion.target) > 0.2 ||
        Math.abs(motion.velocity) > 0.5
      ) {
        scrollToPosition(motion.position);
        frame = view.requestAnimationFrame(tick);
      } else {
        scrollToPosition(motion.target, true);
        noteHeldRest(container, true);
      }
    };
    let fitted = container.clientWidth;
    const retarget = (confirmCue = false, refreshed = false) => {
      lastPixel = undefined;
      if (!container.clientHeight || !line.offsetHeight) return;
      const rewrapped = refreshed || fitted !== container.clientWidth;
      fitted = container.clientWidth;
      const previousTarget = spring.current.target;
      const stacked = container
        .closest(".lyrics-page")
        ?.classList.contains("narrow");
      // Playback follows the line's centre, independent of artwork. Wide
      // lyrics still begin above centre and stop at the padded credits.
      // The Now playing card starts right under its header and keeps one
      // faded line above the current one, as Spicy Lyrics' card does.
      // Expanded over the whole panel, it reads like the lyrics page: the
      // song starts a third down and the current line stays centred.
      const card = compact && !captions && !container.closest(".lyric-preview.expanded");
      const focus = card
        ? Math.min(40, container.clientHeight * 0.14)
        : container.clientHeight / 2;
      const centred = !card;
      // Minimal lyrics in full screen begin lower, as in Spicy Lyrics.
      // Let the spacer follow the viewport without rewriting an inherited
      // property on every resize and flushing styles for every syllable.
      const leadTop = card ? "8px" : captions || (!compact && stacked)
        ? `${Math.max(0, focus - (lines.current[0]?.offsetHeight ?? 0) / 2)}px`
        : settings.lyrics_minimal && !compact && container.closest(".immersive") ? "40%" : "28%";
      if (container.style.getPropertyValue("--lead-top") !== leadTop)
        container.style.setProperty("--lead-top", leadTop);
      const height = container.clientHeight;
      const end = container.scrollHeight - height;
      if (captions) setAtEnd(container.scrollTop >= end - 24);
      const lineTop = line.offsetTop;
      spring.current.target = Math.max(0, Math.min(end, lineTop + (centred ? line.offsetHeight / 2 : 0) - focus));
      let leadLimit = end;
      if (allowBacking && (harmonies.length || backingFloor.current !== undefined)) {
        const base = spring.current.target;
        // Keep the entire lead below the top fade. A short sidebar may
        // have no room to move until the lead finishes.
        leadLimit = protectedLead
          ? Math.max(base, protectedLead.offsetTop - height * 0.10)
          : end;
        let target = Math.max(base, Math.min(leadLimit, backingFloor.current ?? base));
        for (const harmony of harmonies) {
          if (!harmony?.offsetHeight) continue;
          const desired = harmony.offsetTop + (centred ? harmony.offsetHeight / 2 : 0) - focus;
          const candidate = Math.min(end, leadLimit, desired);
          if (!protectedLead || harmony.offsetTop + harmony.offsetHeight <= candidate + height * 0.88)
            target = Math.max(target, candidate);
        }
        spring.current.target = target;
        backingFloor.current = target > base ? target : undefined;
      }
      // Credits in view stay whole: when a pause's dots open near the end,
      // the lyrics move up rather than the credits being pushed off the
      // bottom. The current line still stays in view.
      const credits = container.querySelector<HTMLElement>(
        ":scope > .lyric-end-credits",
      );
      // Read from the row above: held credits are sticky, which moves
      // their own offsetTop.
      const above = credits?.previousElementSibling as HTMLElement | null;
      const aboveEnd = above ? above.offsetTop + above.offsetHeight : Infinity;
      const creditsTop = aboveEnd + (credits ? credits.offsetHeight + (parseFloat(getComputedStyle(credits).marginTop) || 0) : 0) - height;
      scrollBounds.current = { end, creditsTop, beforeCredits: above };
      const holding =
        !!above &&
        aboveEnd < spring.current.target + height;
      // The card keeps its faded line above the current one even here;
      // aiming at the line's top edge slid it to the very top and back.
      if (holding)
        spring.current.target = Math.max(
          spring.current.target,
          Math.min(end, leadLimit, lineTop - (card ? focus : 0)),
        );
      // The dots grow over half a second; a spring chasing them would let
      // the credits dip out of view first. Shifting in the same frame keeps
      // them still while the lyrics move up.
      // Measured from where the lyrics end, not the whole-pixel scroll
      // height, which lags the dots' fractional growth.
      // The gap is kept from when the scroll rested, so rounding can't add
      // up while the dots keep growing.
      const held = heldEnd.current;
      const anchored =
        holding &&
        following &&
        !!held &&
        Math.abs(container.scrollTop - held.top) < 2;
      if (anchored) {
        const viewport = container.getBoundingClientRect();
        const scale = viewport.height / height || 1;
        const gap = (viewport.bottom - above!.getBoundingClientRect().bottom) / scale;
        const shift = held.gap - gap;
        if (shift > 0) {
          container.scrollTop += shift;
          spring.current.position = container.scrollTop;
          if (glide.current) glide.current.from += shift;
        }
      }
      // A pause opening above held credits only pushes the lyrics up; the
      // scroll stays where it rested rather than re-aiming at the dots.
      if (anchored && line === waiting.current)
        spring.current.target = container.scrollTop;
      heldEnd.current = !holding
        ? null
        : anchored
          ? { top: container.scrollTop, gap: held.gap }
          : held;
      // Pinned only once the credits really sit in view: pinning them while
      // the scroll is still on its way, or in a card too short to reach
      // the target, drew them over the lines still below.
      holdEnd.current = holding;
      container.toggleAttribute(
        "data-hold-end",
        holding && (anchored || creditsTop <= container.scrollTop + 2),
      );
      if (!following) {
        spring.current.velocity = 0;
        setReturnDirection(
          container.scrollTop > spring.current.target ? "up" : "down",
        );
        return;
      }
      // Width changes move the same line in document space. Move the scroll
      // trajectory with it without restarting an active spring or seek glide.
      if (rewrapped && frame && !anchored && !reworded && !placingCue) {
        const delta = spring.current.target - previousTarget;
        spring.current.position += delta;
        if (glide.current) glide.current.from += delta;
        scrollToPosition(spring.current.position, true);
        return;
      }
      if (rewrapped || reworded || !placed.current || placingCue || (snapSeeks && jumped.current)) {
        reworded = false;
        view.cancelAnimationFrame(frame);
        frame = 0;
        glide.current = undefined;
        scrollToPosition(spring.current.target, true);
        spring.current.position = container.scrollTop;
        spring.current.velocity = 0;
        placed.current = Math.abs(container.scrollTop - spring.current.target) <= 1;
        if (placingCue && placed.current) {
          // Spotify can lay out the sidebar again after the cue's React commit.
          if (confirmCue) placedCue.current = followCue;
          else if (!placementFrame) placementFrame = view.requestAnimationFrame(() => {
            placementFrame = 0;
            retarget(true);
          });
        }
        return;
      }
      // Smooth scrolling off: the browser's own smooth scroll, not the spring.
      const native = settings.lyrics_smooth_scroll === false;
      if (jumped.current && !settings.reduce_motion && !native)
        glide.current = {
          from: container.scrollTop,
          start: performance.now(),
        };
      if (settings.reduce_motion || native) {
        container.scrollTo({
          top: spring.current.target,
          behavior: native && !settings.reduce_motion ? "smooth" : "instant",
        });
        spring.current.position = spring.current.target;
        spring.current.velocity = 0;
      } else if (!frame) {
        last = performance.now();
        frame = view.requestAnimationFrame(tick);
        animator.current?.scheduleAfterScroll();
      }
    };
    retarget();
    reflow.current = (shift, refreshed = false) => {
      // Expanding a previously unseen line may change its wrapping. Keep
      // the visible text anchored and recompute the exact scroll target.
      if (shift) {
        writtenTop.current = undefined;
        container.scrollTop += shift;
        spring.current.position += shift;
        if (backingFloor.current !== undefined) backingFloor.current += shift;
        if (glide.current) glide.current.from += shift;
      }
      retarget(false, refreshed);
    };
    let resizeFrame = 0;
    const observer = new ResizeObserver(entries => {
      if (container.clientWidth !== fitted || entries.some(entry => entry.target.classList.contains("lyric-wait"))) {
        view.cancelAnimationFrame(resizeFrame);
        resizeFrame = 0;
        retarget();
        return;
      }
      if (!resizeFrame) resizeFrame = view.requestAnimationFrame(() => {
        resizeFrame = 0;
        retarget();
      });
    });
    observer.observe(container);
    observer.observe(line);
    for (const harmony of harmonies) if (harmony) observer.observe(harmony);
    if (protectedLead && protectedLead !== line) observer.observe(protectedLead);
    container
      .querySelectorAll(".lyric-wait, :scope > .lyric-end-credits")
      .forEach((row) => observer.observe(row));
    const album = container
      .closest(".lyrics-page")
      ?.querySelector(".lyrics-album");
    if (album) observer.observe(album);
    return () => {
      reflow.current = undefined;
      view.cancelAnimationFrame(frame);
      view.cancelAnimationFrame(placementFrame);
      view.cancelAnimationFrame(resizeFrame);
      observer.disconnect();
    };
  }, [
    primary,
    backing,
    firstLead,
    selected,
    positionJumped,
    following,
    lyrics,
    settings.reduce_motion,
    settings.lyric_size,
    settings.romanized,
    settings.lyrics_translations,
    showSections,
    settings.lyrics_minimal,
    settings.lyrics_smooth_scroll,
    footerMode,
    compact,
    captions,
    snapSeeks,
    instantSeek,
    followCue,
    placingCue,
    scrollGap?.start,
  ]);
  useLayoutEffect(() => {
    // Held until follow mode resumes, so a jump while browsing still glides.
    if (following) jumped.current = false;
  }, [positionMs, following]);
  useEffect(() => {
    if (following || !lyrics.synced) return;
    if (performance.now() - browsedAt.current < BROWSE_COOLDOWN_MS) return;
    const container = scroll.current,
      line = lines.current[primary];
    if (!container || !line) return;
    const view = container.getBoundingClientRect(),
      box = line.getBoundingClientRect();
    if (Math.min(box.bottom, view.bottom) - Math.max(box.top, view.top) >= 5)
      setFollowing(true);
  }, [positionMs, following, primary, lyrics.synced]);
  const highlighter = !!settings.lyrics_highlighter && lyrics.synced;
  const inkFrames = useMemo<InkFrames | undefined>(() => highlighter ? new Set() : undefined, [highlighter]);
  const distant = useDistantRows(scroll, lyrics, settings, reflow, provisional,
    lyrics.synced && !captions && !reviewQuotes && (provisional || lyrics.lines.length >= 24));
  const markerStarts = useMemo(() => highlighter ? nextMarkerStarts(lyrics.lines) : undefined, [lyrics.lines, highlighter]);
  // Only the fading rows need the continuous clock. Keep the list stable
  // between boundaries, including when two singers finish close together.
  const voiceLead = lyricEntryLead(playing, appleStyle, !!settings.reduce_motion, !!settings.lyrics_simple);
  const voiceBoundaries = useMemo(() => songVoices && lyrics.synced && !settings.reduce_motion
    ? ends.flatMap((end, i) => {
        if (!songVoices[i]?.lineRgb) return [];
        const line = lyrics.lines[i];
        const times = [end, end + VOICE_FADE_MS];
        // Stop the frame fast path before the animator paints its first sweep.
        if (voiceLead && (line.words.length || highlighter)) times.push(line.start_ms - voiceLead);
        return times;
      }).sort((a, b) => a - b)
    : [], [songVoices, lyrics.synced, lyrics.lines, settings.reduce_motion, ends, voiceLead, highlighter]);
  const voiceTime = lineClock(voiceBoundaries, lyricTime);
  const fading = useMemo(() => ends.flatMap((end, i) =>
    songVoices?.[i]?.lineRgb && voiceTime >= end && voiceTime < end + VOICE_FADE_MS ? [i] : []
  ), [ends, songVoices, voiceTime]);
  // Only the main text uses the fading tint. Keep it off translations
  // and readings, and leave the word springs on the display clock.
  const lastFade = useRef({ rows: fading, at: -Infinity, time: -Infinity });
  const paintFade = useCallback((time: number) => {
    if (!fading.length) return;
    const last = lastFade.current;
    const now = performance.now();
    if (playing && last.rows === fading && time >= last.time && time - last.time < 100 &&
      now - last.at < 1000 / 30 - 1) return;
    const entering = last.rows !== fading || last.at === -Infinity;
    last.rows = fading;
    last.at = now;
    last.time = time;
    for (const i of fading) {
      const row = lines.current[i];
      if (!row || (!entering && playing && !row.hasAttribute("data-lyric-near"))) continue;
      const presence = 1 - (time - ends[i]) / VOICE_FADE_MS;
      (row.firstElementChild as HTMLElement | null)?.style.setProperty("--voice-fade", presence.toFixed(4));
    }
  }, [fading, ends, playing]);
  useLayoutEffect(() => paintFade(lyricTime), [paintFade, lyricTime]);
  // The active countdown installs its clock in a child layout effect.
  useLayoutEffect(() => {
    if (gap) countdown.current?.(followPosition);
  }, [gap, followPosition, settings.reduce_motion, gapsAfterLine, gapsBeforeHeading]);
  // Keep a periodic React tick for the queue, credits and transport.
  useLayoutEffect(() => {
    if (!frameConsumer || !playing || !lyrics.synced || !following ||
      holdScroll || placingCue || cueLine) return;
    frameConsumer.current = position => {
      const time = position + offset;
      if (time < lyricTime || time - lyricTime >= 100 ||
        lineClock(boundaries, time) !== followBoundary ||
        lineClock(boundaries, time + scrollLead) !== scrollBoundary ||
        lineClock(voiceBoundaries, time) !== voiceTime) return false;
      animator.current?.update(time, playing);
      if (inkFrames) for (const draw of inkFrames) draw(time);
      paintFade(time);
      if (gap) countdown.current?.(time);
      return true;
    };
    return () => { frameConsumer.current = undefined; };
  }, [frameConsumer, playing, lyrics, inkFrames, gap, following, holdScroll, placingCue, cueLine, offset,
    lyricTime, boundaries, followBoundary, scrollLead, scrollBoundary, voiceBoundaries, voiceTime, paintFade]);
  const rowTime = highlighter ? lyricTime : lineClock(boundaries, lyricTime);
  const gapStart = gap?.start;
  const rows = useMemo(() => {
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
          reduceMotion={settings.reduce_motion}
          visible={visible}
        />
      );
    };
    return <>
      {waitingDots(gapsAfterLine.get(-1))}
      {lyrics.lines.map((line, index) => {
        const end = ends[index];
        const sung = rowTime >= line.start_ms && rowTime < end;
        const voice = songVoices?.[index];
        // Early scroll can move ahead while the current singer is still finishing.
        const voiceActive = !!voice?.lineRgb && sung;
        const entering = !!voice?.lineRgb && voiceLead > 0 && (line.words.length > 0 || highlighter) &&
          voiceTime >= line.start_ms - voiceLead && rowTime < line.start_ms;
        const voiceGlow = voiceActive || entering ? 1 : fading.includes(index) ? "var(--voice-fade)" : undefined;
        const playing = active.includes(index) || voiceActive;
        const distance = Math.abs(index - primary);
        // Until visibility is known, build only the opening window. The
        // first row is also the reference for font and layout changes.
        const distantHeight = distant === null
          ? index > 0 && distance > (provisional ? 4 : 8) ? 0 : undefined
          : distant?.get(index);
        const past = !playing && scrollBoundary >= end;
        // NPV uses the same focus transition at 1/1.6 of the page's text size.
        const blur = settings.lyrics_text_blur === false || !lyrics.synced || captions || playing
          ? 0 : lineBlur(distance) * (compact ? 0.625 : 1);
        return (
          <Fragment key={`${line.start_ms}-${index}`}>
            {waitingDots(gapsBeforeHeading.get(index))}
            {showSections && line.section && <SectionHeading line={line} blur={blur} voices={voice?.headingVoices} />}
            <LyricRow
              line={line}
              distantHeight={!playing && !sung && distance > 2 && !voiceGlow ? distantHeight : undefined}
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
              // A line keeps following the song until its last word ends,
              // even after the next line takes over, so the pen finishes
              // at the singing's pace; then it keeps all its ink. Lines
              // not being sung hold still, so they skip rendering.
              time={
                !highlighter
                  ? 0
                  : playing || sung
                    ? rowTime
                    : rowTime >= line.start_ms
                      ? Infinity
                      : -Infinity
              }
            />
            {waitingDots(gapsAfterLine.get(index))}
          </Fragment>
        );
      })}
    </>;
  }, [lyrics, distant, provisional, ends, rowTime, scrollBoundary, active, primary, gapStart, gapsAfterLine, gapsBeforeHeading,
    settings.reduce_motion, settings.lyrics_text_blur, songVoices, voiceLead, voiceTime, fading, captions, compact, showSections, reviewQuotes, lineActions, highlighter, inkFrames, appleStyle, markerStarts, tuning]);
  if (lyrics.instrumental)
    return (
      <div className="lyrics-message" data-rainbow-lyrics={rainbowMode(settings.lyrics_rainbow, settings.reduce_motion)}>
        <Music2 />
        <h2 className="rainbow-text">Instrumental</h2>
        <p className="rainbow-text">Enjoy the music</p>
        <LyricCredits lyrics={lyrics} />
      </div>
    );
  return (
    <div
      className={`lyrics-display ${compact ? "compact" : ""} ${footerMode !== "off" ? "has-pinned-footer" : ""} ${!lyrics.synced ? "static-lyrics" : ""} ${settings.reduce_motion ? "reduce-motion" : ""} ${settings.lyrics_simple ? "simple-lyrics" : ""} ${settings.lyrics_right_align ? "lyrics-right" : ""} ${!!settings.lyrics_flip_duet !== rightToLeft ? "lyrics-flip-duet" : ""} ${settings.lyrics_wide_duet === false ? "" : "lyrics-wide-duet"} ${lyrics.synced && settings.lyrics_line_hover ? "lyrics-line-hover" : ""} ${hasDuet ? "has-duet" : ""} ${settings.lyrics_minimal && !compact ? "minimal" : ""} ${highlighter ? "highlighter" : ""} ${settings.lyrics_keep_overlaps !== false ? "keep-overlaps" : ""} ${lyrics.synced && lyrics.lines.length && lyricTime >= lastEnd ? "all-sung" : ""} ${settings.lyrics_credits_follow && endsOnRight(lyrics.lines, !!(settings.lyrics_flip_duet || settings.lyrics_right_align)) ? "credits-right" : ""}`}
      data-following={following}
      data-animator={preset}
      data-apple-style={appleStyle || undefined}
      data-rainbow-lyrics={rainbowMode(settings.lyrics_rainbow, settings.reduce_motion)}
      style={
        {
          ...(highlighter
            ? {
                "--highlighter-ink": markerColour(
                  settings.lyrics_highlighter_color,
                ),
              }
            : {}),
        } as CSSProperties
      }
    >
      {sections.length > 0 && <div ref={pinnedLayer} className="lyric-pinned-sections" aria-hidden="true">
        {sections.map(i => <SectionHeading key={i} line={lyrics.lines[i]} blur={0} voices={songVoices?.[i]?.headingVoices} />)}
      </div>}
      <div
        className="lyric-scroll"
        data-at-end={atEnd}
        onScroll={(event) => {
          drawPinned();
          const node = event.currentTarget;
          const writersEnd = scrollingWriters.current;
          let end = scrollBounds.current?.end ?? node.scrollHeight - node.clientHeight;
          const pending = writtenTop.current;
          writtenTop.current = undefined;
          let top = following && !holdEnd.current && pending !== undefined
            ? Math.max(0, Math.min(end, pending)) : node.scrollTop;
          if (!following && writersEnd) {
            end = Math.min(end, Math.max(0, writersEnd.offsetTop + writersEnd.offsetHeight - node.clientHeight));
            if (top > end + 1) node.scrollTop = top = end;
          }
          // Only the Now playing card fades its top by scroll distance. The
          // value stops changing once the fade is whole, so scrolling does
          // not restyle the lyrics on every frame.
          if (compact) {
            const scrolled = `${Math.min(80, Math.round(top))}px`;
            if (node.style.getPropertyValue("--scrolled") !== scrolled)
              node.style.setProperty("--scrolled", scrolled);
          }
          const nearEnd = top >= end - 24;
          if (nearEnd !== atEnd) setAtEnd(nearEnd);
          noteHeldRest(node, false, top);
          if (!following)
            setReturnDirection(
              top > spring.current.target ? "up" : "down",
            );
        }}
        ref={scroll}
        onWheel={captions ? undefined : (event) => {
          if (event.deltaY !== 0) browse();
        }}
        onTouchStart={captions ? undefined : browse}
        tabIndex={captions ? undefined : 0}
        onKeyDown={captions ? undefined : (event) => {
          if (
            [
              "ArrowUp",
              "ArrowDown",
              "PageUp",
              "PageDown",
              "Home",
              "End",
            ].includes(event.key)
          )
            browse();
        }}
      >
        <div ref={leadSpace} className="lyric-spacer" />
        {rows}
        {!captions && footerMode !== "full" && (
          <div className={footerMode === "no_writers" ? "lyric-end-credits lyric-writers-end" : "lyric-end-credits"}
            ref={hasScrollingWriters ? scrollingWriters : undefined}>
            {writerCredits}
            {footerMode === "off" && footer}
          </div>
        )}
        {measureFooterSpace && <div ref={footerSpace} className="lyric-footer-space" aria-hidden="true" />}
      </div>
      {!compact && !captions && <OverlayScrollbar scroll={scroll} label="Scroll lyrics" browse={browse}
        edgeSelector=".lyrics-page, .lyrics-popout" contentKey={lyrics} />}
      {footerMode !== "off" && (
        <div
          ref={pinnedFooter}
          className="lyric-end-credits lyric-pinned-footer"
          role="region"
          aria-label="Pinned lyrics footer"
        >
          {footerMode === "full" && writerCredits}
          {footer}
        </div>
      )}
      {!following &&
        lyrics.synced &&
        settings.lyrics_follow_button !== false && (
          <button
            type="button"
            className="follow-lyrics"
            title="Return to current lyric"
            aria-label="Return to current lyric"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setFollowing(true)}
          >
            {returnDirection === "up" ? (
              <ChevronUp size={28} strokeWidth={2.5} />
            ) : (
              <ChevronDown size={28} strokeWidth={2.5} />
            )}
          </button>
        )}
    </div>
  );
}

// Every line remains a seek target. Zero means plain text with natural
// height until the row has been near enough to measure its animated words.
function useDistantRows(scroll: { current: HTMLDivElement | null }, lyrics: Lyrics, settings: Settings,
  reflow: { current: ((shift: number, refreshed?: boolean) => void) | undefined }, provisional: boolean, enabled: boolean) {
  const [revision, refresh] = useState(0);
  const measuredRevision = useRef(0);
  const layout = useMemo(() => ({}), [lyrics, enabled, revision, settings.lyric_size, settings.lyric_font,
    settings.lyrics_font_enabled, settings.lyrics_wide_duet, settings.lyrics_animator, settings.lyrics_simple,
    settings.lyrics_highlighter]);
  const [snapshot, setSnapshot] = useState<{ layout: object; heights: Map<number, number> }>();
  useLayoutEffect(() => {
    const container = scroll.current;
    const view = container?.ownerDocument.defaultView;
    if (!enabled || !container || !view) return;
    // After resizing settles, distant rows lose their old placeholder
    // heights. Account for that last change before the next paint.
    if (measuredRevision.current !== revision) {
      measuredRevision.current = revision;
      reflow.current?.(0, true);
    }
    const rows = container.querySelectorAll<HTMLElement>(":scope > .lyric-line");
    if (rows.length !== lyrics.lines.length) return;
    const indices = new Map<Element, number>();
    const heights = new Map<Element, number>();
    const distant = new Set<Element>();
    let live = true;
    const publish = () => {
      const sizes = new Map<number, number>();
      for (const row of distant) sizes.set(indices.get(row)!, heights.get(row) ?? 0);
      setSnapshot({ layout, heights: sizes });
    };
    // Leave room for fast scrolling and the marker's first measurement.
    // Active vocals also stay mounted independently of this window.
    const visibility = new view.IntersectionObserver(entries => {
      if (!live) return;
      for (const entry of entries) {
        if (entry.isIntersecting) distant.delete(entry.target);
        else distant.add(entry.target);
      }
      publish();
    }, { root: container, rootMargin: provisional ? "160px 0px" : "320px 0px" });
    // A resize or font swap invalidates even the heights of hidden lines.
    // Always keep the first line fully laid out as a font size reference.
    const invalidate = () => {
      if (!live) return;
      live = false;
      refresh(value => value + 1);
    };
    let width: number | undefined;
    let resizeTimer = 0;
    const settle = () => {
      // Keep offscreen placeholders during a drag. Rebuilding both observers
      // on every width change repeatedly expands the same distant lyrics.
      view.clearTimeout(resizeTimer);
      resizeTimer = view.setTimeout(invalidate, 220);
    };
    const measure = new view.ResizeObserver(entries => {
      if (!live) return;
      let changed = false;
      let shift = 0;
      let resized = false;
      for (const entry of entries) {
        const row = entry.target;
        if (row === container) {
          if (width !== undefined && width !== entry.contentRect.width) settle();
          width = entry.contentRect.width;
          continue;
        }
        // Only cache natural heights. At fractional zoom a fixed placeholder
        // can measure slightly shorter on every write, moving the scroll anchor.
        if ((row as HTMLElement).style.height) continue;
        const height = entry.borderBoxSize[0]?.blockSize;
        if (!height || height === heights.get(row)) continue;
        const previous = heights.get(row);
        if (row === rows[0] && previous) settle();
        if (previous && !resizeTimer) {
          resized = true;
          if ((row as HTMLElement).offsetTop + height <= container.scrollTop) shift += height - previous;
        }
        heights.set(row, height);
        changed ||= distant.has(row);
      }
      if (changed) publish();
      if (resized && !resizeTimer) reflow.current?.(shift);
    });
    measure.observe(container);
    rows.forEach((row, i) => {
      indices.set(row, i);
      measure.observe(row, { box: "border-box" });
      if (i > 0) visibility.observe(row);
    });
    container.ownerDocument.fonts.addEventListener("loadingdone", invalidate);
    return () => {
      live = false;
      view.clearTimeout(resizeTimer);
      container.ownerDocument.fonts.removeEventListener("loadingdone", invalidate);
      measure.disconnect();
      visibility.disconnect();
    };
  }, [enabled, layout, lyrics, scroll, provisional, reflow]);
  return !enabled ? undefined : snapshot?.layout === layout ? snapshot.heights : null;
}

const SectionHeading = memo(function SectionHeading({ line, blur, voices }: {
  line: Line; blur: number; voices?: readonly HeadingVoice[];
}) {
  return <div className={`lyric-section${line.opposite ? " opposite" : ""}`}
    dir="auto" style={{ "--blur": `${blur}px` } as CSSProperties}>
    <span className="rainbow-text">{line.section}{voices?.length ? " · " : ""}</span>
    {voices?.length ? headingArtists(voices).map(({ before, name, rgb }, index) => <Fragment key={index}>
      {before && <span className="rainbow-text">{before}</span>}
      <span className="lyric-section-voice rainbow-text" style={{ "--voice-rgb": rgb } as CSSProperties}>{name}</span>
    </Fragment>) : null}
  </div>;
});

/** One lyric line. Memoised: while a song plays only the lines whose role,
 *  blur or ink changes render again, not every word of every line. */
const LyricRow = memo(function LyricRow({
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
  time: number;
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
      onMouseDown={readOnly ? undefined : (event) => event.preventDefault()}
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
  const groups = useMemo(() => wordGroups(line.words), [line]);
  if (!line.words.length)
    return <span className="lyric-plain">{line.text.split(/(\s+)/u).map((part, index) => part.trim()
      ? <span className={reviewQuotes ? "review-plain-word" : undefined} key={index}>{part}</span> : part)}</span>;
  return (
    <>
      {groups.flatMap((group, index) => {
        const appleTiming = appleStyle ? appleWordTiming(group) : undefined;
        // A long hyphenated run like "no-oh-oh-oh" wraps at its hyphens
        // instead of moving to a line of its own.
        const runs: (typeof group)[] = [[]];
        group.forEach((word, part) => {
          runs.at(-1)!.push(word);
          if (part < group.length - 1 && /[-‐]$/u.test(word.text))
            runs.push([]);
        });
        let offset = 0;
        return runs.map((run, piece) => {
          const at = offset;
          offset += run.length;
          return (
            <LyricWord
              key={`${index}-${piece}`}
              words={run}
              offset={at}
              total={group.length}
              appleTiming={appleTiming}
              voiceRgbs={voiceRgbs}
            />
          );
        });
      })}
    </>
  );
});

const SKELETON_WIDTHS = [71, 56, 87, 48, 76, 63, 90, 52, 69, 81, 59, 74];
/** Placeholder lines where the lyrics will land, while they are fetched. */
export function LyricsSkeleton() {
  return (
    <div className="lyrics-skeleton" role="status" aria-label="Loading lyrics">
      <div className="lyrics-skeleton-lines" aria-hidden="true">
        {SKELETON_WIDTHS.map((width, index) => (
          <span
            key={index}
            style={{ width: `${width}%`, "--line": index } as CSSProperties}
          />
        ))}
      </div>
    </div>
  );
}
