import { useShortEndings } from "./lyric-wrapping";
import { drawPinnedHeading, timedSections } from "./pinned-sections";
import { useLatest } from "../component-refs";
import { preventDefault } from "../listen";
import { useVoiceFade } from "./use-voice-fade";
import { upperBound } from "../timeline";
import { activeLines, lineClock, lyricTimeline, placeGaps, sameLineStarts } from "./lyric-timeline";
import { rightToLeftSong } from "./text-direction";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Music2 } from "lucide-react";
import { LyricAnimator, lyricEntryLead } from "./lyric-animator";
import { useBlurDiagnostics } from "./blur-diagnostics";
import { useMotionTuning } from "./use-motion-tuning";
import { frameDue } from "./frame-cap";
import { measureLyricScroll } from "./lyric-scroll";
import { markerColour, nextMarkerStarts, type InkFrames } from "./highlighter";
import { OverlayScrollbar } from "../overlay-scrollbar";
import { rainbowMode, watchLyricRows } from "./rainbow-text";
import { glideScroll, GLIDE_MS, stepScroll, tuneMotion, vocalGap, type ScrollSpring } from "./lyric-motion";
import type { Line, Lyrics } from "./types";
import { defaults, type Settings } from "../settings";
import { LyricCredits } from "../credits";
import type { PositionFrame } from "../playback";
import { followLyricFrames, SEEK_JUMP_MS } from "./lyric-frames";
import { resolveSongVoices } from "./voice-colors";
import { SectionHeading } from "./lyric-row";
import { createLyricRows } from "./lyric-rows";
import { useDistantRows } from "./use-distant-rows";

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
const LINE_SEEK_SETTLE_MS = 750;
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

export function InstrumentalMessage({ lyrics, settings }: { lyrics: Lyrics; settings: Settings }) {
  return (
    <div className="lyrics-message" data-rainbow-lyrics={rainbowMode(settings.lyrics_rainbow, settings.reduce_motion)}>
      <Music2 />
      <h2 className="rainbow-text">Instrumental</h2>
      <p className="rainbow-text">Enjoy the music</p>
      <LyricCredits lyrics={lyrics} />
    </div>
  );
}

export function LyricsDisplay({
  lyrics,
  positionMs: renderedPosition,
  frameConsumer,
  offset = 0,
  provisional = false,
  playing,
  settings,
  onSeek,
  pinSections = false,
  compact = false,
  captions = false,
  writers,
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
  // Layout and hover can rerender this display between lyric boundaries.
  // Use the position already painted on the last playback frame.
  const clock = frameConsumer?.current;
  const positionMs = clock ? clock.position + offset : renderedPosition;
  const scroll = useRef<HTMLDivElement>(null);
  useShortEndings(scroll, lyrics, settings, !compact && !captions);
  useLayoutEffect(() => {
    if (scroll.current) return watchLyricRows(scroll.current, settings.lyrics_rainbow);
  }, [lyrics, settings.lyrics_rainbow, settings.lyrics_highlighter, settings.lyrics_animator, settings.lyrics_simple,
    settings.lyric_size, settings.lyric_font, settings.lyrics_font_enabled, settings.lyrics_right_align,
    settings.lyrics_flip_duet, settings.lyrics_wide_duet, settings.lyrics_section_display, settings.lyrics_pinned_footer]);
  const showSections = settings.lyrics_section_display === "on" && !captions;
  const showSingerColors = settings.lyrics_section_display !== "off" && !captions;
  const songVoices = useMemo(() => showSingerColors && lyrics.lines.some(line => line.section)
    ? resolveSongVoices(lyrics.lines) : undefined, [lyrics.lines, showSingerColors]);
  const scrollingCredits = useRef<HTMLDivElement>(null);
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
    const credits = pinned ?? scrollingCredits.current;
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
  const hasScrollingWriters = footerMode === "no_writers" && !!writerNames?.length;
  const writerCredits = useMemo(() => writerNames ? <WriterCredits names={writerNames} /> : null, [writerNames]);
  const footer = useMemo(() => <div className={upNext ? "lyric-credits-row" : undefined}>
    <LyricCredits lyrics={lyrics} expanded>
      {syncPrompt}
    </LyricCredits>
    {upNext}
  </div>, [lyrics, syncPrompt, upNext]);
  useLayoutEffect(() => {
    const container = scroll.current;
    const credits = scrollingCredits.current;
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
  const followRows = useRef<((time: number) => void) | undefined>(undefined);
  const transport = useLatest({ playing, positionMs, onSeek });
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
  const scrollBounds = useRef<ReturnType<typeof measureLyricScroll>>(undefined);
  // Where held credits rest, noted wherever the scroll settles (not only
  // at the very end: the current line can hold the scroll above it), so
  // the first frames of the dots opening are corrected too. A scroll event
  // notes it only when none is known, and a spot the scroll still sits on
  // is kept, or growth read before it is corrected would be taken as rest.
  const noteHeldRest = (container: HTMLElement, settled: boolean, measuredTop?: number) => {
    const bounds = scrollBounds.current;
    const above = bounds?.beforeCredits;
    if (!above) {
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
  const { ends, boundaries, lastEnd, hasDuet, introLead, lastLead, leadAt } =
    useMemo(() => lyricTimeline(lyrics.lines), [lyrics.lines]);
  const creditsRight = lastLead !== undefined && lyrics.lines[lastLead].opposite !==
    !!(settings.lyrics_flip_duet || settings.lyrics_right_align);
  const scrollBoundary = lineClock(boundaries, scrollTime);
  const followBoundary = lineClock(boundaries, followPosition);
  // Prepare countdowns from the timeline ends before looking up the current gap.
  const gaps = useMemo(
    () => placeGaps(lyrics.lines, showSections, ends), [lyrics.lines, showSections, ends]);
  const gap = useMemo(() => lyrics.synced && selected === undefined
    ? vocalGap(lyrics.lines, followBoundary) : undefined, [lyrics, selected, followBoundary]);
  const gapLead = !placingCue && gap ? leadAt(gap.end) : undefined;
  const sungTime = useRef(lyricTime);
  sungTime.current = lyricTime;
  const scrollGap = gapLead !== undefined && lyrics.lines[gapLead].start_ms === gap?.end ? gap : undefined;
  // A countdown stays mounted while hidden. Its row only changes when
  // the gap layout changes or the lyrics view itself is replaced.
  const countdownRows = useRef<NodeListOf<Element> | undefined>(undefined);
  useLayoutEffect(() => {
    countdownRows.current = lyrics.synced && gaps
      ? scroll.current?.querySelectorAll(".lyric-wait") : undefined;
  }, [lyrics.synced, lyrics.instrumental, gaps]);
  const active = useMemo(() => activeLines(lyrics.lines, scrollBoundary), [lyrics.lines, scrollBoundary]);
  // Keep the lead as the visual focus even when scrolling towards a backing vocal.
  const leadBoundary = holdScroll ? lineClock(boundaries, followTime) : scrollBoundary;
  const latestLead = leadAt(leadBoundary);
  const cueLineIndex = placingCue ? active.findLast(index => !lyrics.lines[index].background) ?? active.at(-1) : undefined;
  const followActive = useMemo(() => holdScroll ? activeLines(lyrics.lines, leadBoundary) : active,
    [holdScroll, lyrics.lines, leadBoundary, active]);
  const primary = selected ?? cueLineIndex ?? latestLead
    ?? (captions ? followActive.at(-1) : undefined)
    ?? introLead;
  const pinnedLayer = useRef<HTMLDivElement>(null);
  const sections = useMemo(() => pinSections && showSections && lyrics.synced
    ? timedSections(lyrics.lines, ends) : [], [pinSections, showSections, lyrics.synced, lyrics.lines, ends]);
  // Follow playback even when scrolling ahead. During overlaps, the earlier
  // section keeps its heading until its last vocal finishes.
  const currentSection = selected === undefined
    ? sections.findIndex(({ start, end }) => start <= lyricTime && lyricTime < end)
    : sections.findLastIndex(({ index }) => index <= selected);
  const pinnedLine = sections[currentSection]?.index;
  const drawPinned = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const container = scroll.current;
    const layer = pinnedLayer.current;
    if (!container || !layer) return;
    const headings = container.querySelectorAll<HTMLElement>(":scope > .lyric-section");
    const heading = headings[currentSection];
    if (!heading) return;
    const next = headings[currentSection + 1];
    const draw = () => drawPinnedHeading(container, layer, heading, next);
    drawPinned.current = draw;
    const observer = new ResizeObserver(draw);
    observer.observe(container);
    observer.observe(heading);
    return () => {
      drawPinned.current = undefined;
      observer.disconnect();
      container.style.removeProperty("--section-room");
      heading.removeAttribute("data-pinned");
    };
  }, [sections, currentSection]);
  useLayoutEffect(() => { drawPinned.current?.(); });
  const backing = useMemo(() => {
    // Active indices are in display order. Most lines have no later harmony.
    if (!followActive.length || followActive[followActive.length - 1] <= primary) return;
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
  const tuning = useMotionTuning(settings.lyrics_animator);
  const { preset } = tuning;
  const appleStyle = preset === "AppleStyle" && lyrics.synced && !settings.lyrics_simple;
  useLayoutEffect(() => {
    tuneMotion(tuning);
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
  }, [lyrics, settings.reduce_motion, settings.lyrics_simple, settings.lyrics_highlighter, settings.lyrics_rainbow, songVoices, tuning.key, appleStyle]);
  useLayoutEffect(() => {
    if (positionJumped || cueLine) animator.current?.reset();
    animator.current?.update(lyricTime, playing);
  }, [lyricTime, playing, cueLine, lyrics, settings.reduce_motion, settings.lyrics_simple, settings.lyrics_highlighter, settings.lyrics_rainbow, songVoices, tuning.key, appleStyle]);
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
    translations: settings.lyrics_translations,
    showSections,
  });
  useLayoutEffect(() => {
    const before = wording.current;
    // A wording-only update can rewrap the same lines. Follow the new
    // layout immediately, without animating a change of song position.
    let reworded = before.lyrics !== lyrics
      ? sameLineStarts(before.lyrics.lines, lyrics.lines)
      : before.translations !== settings.lyrics_translations || before.showSections !== showSections;
    wording.current = {
      lyrics,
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
    // The next row's check, so playback frames in between cost nothing.
    let rowsFrom = Infinity, rowsUntil = -Infinity;
    const retarget = (confirmCue = false, refreshed = false) => {
      lastPixel = undefined;
      const bounds = measureLyricScroll({
        container, line, first: lines.current[0], credits: scrollingCredits.current,
        compact, captions, minimal: settings.lyrics_minimal,
        harmonies, protectedLead, floor: backingFloor.current,
        time: sungTime.current,
      });
      if (!bounds) return;
      rowsFrom = Infinity;
      const rewrapped = refreshed || fitted !== container.clientWidth;
      fitted = container.clientWidth;
      const previousTarget = spring.current.target;
      scrollBounds.current = bounds;
      const { height, end, beforeCredits: above, creditsTop } = bounds;
      if (captions) setAtEnd(container.scrollTop >= end - 24);
      backingFloor.current = bounds.floor;
      spring.current.target = bounds.target;
      const holding = !!above;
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
        const gap = (viewport.bottom - above.getBoundingClientRect().bottom) / scale;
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
    followRows.current = time => {
      sungTime.current = time;
      const bounds = scrollBounds.current;
      if (!bounds || (time >= rowsFrom && time < rowsUntil)) return;
      const now = bounds.sungAt(time);
      rowsFrom = time;
      rowsUntil = now.next;
      if (now.offset !== bounds.sung.offset) retarget();
    };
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
    countdownRows.current?.forEach(row => observer.observe(row));
    if (scrollingCredits.current) observer.observe(scrollingCredits.current);
    const album = container
      .closest(".lyrics-page")
      ?.querySelector(".lyrics-album");
    if (album) observer.observe(album);
    return () => {
      reflow.current = undefined;
      followRows.current = undefined;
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
  // A seek within a tall line changes its row without changing the line.
  useLayoutEffect(() => followRows.current?.(lyricTime), [lyricTime]);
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
  const voiceLead = lyricEntryLead(playing, appleStyle, !!settings.reduce_motion, !!settings.lyrics_simple);
  const { voiceBoundaries, voiceTime, fading, paintFade } = useVoiceFade(
    lines, lyrics.lines, lyrics.synced && !settings.reduce_motion ? songVoices : undefined,
    ends, voiceLead, highlighter, playing, lyricTime,
  );
  // The active countdown installs its clock in a child layout effect.
  useLayoutEffect(() => {
    if (gap) countdown.current?.(followPosition);
  }, [gap, followPosition, settings.reduce_motion, gaps]);
  // Queue changes are handled by the playback clock.
  useLayoutEffect(() => {
    if (!clock || !playing || (lyrics.synced && !following) ||
      holdScroll || placingCue || cueLine) return;
    // Forward frames only need the next crossing. Rewinds and jumps go
    // through React, which resolves the new position by binary search.
    const nextLine = boundaries[upperBound(boundaries, lyricTime)] ?? Infinity;
    const nextScroll = scrollLead
      ? boundaries[upperBound(boundaries, lyricTime + scrollLead)] ?? Infinity : nextLine;
    const nextVoice = voiceBoundaries[upperBound(voiceBoundaries, lyricTime)] ?? Infinity;
    return followLyricFrames(clock, animator, offset, lyricTime, Math.min(nextLine, nextVoice), time => {
      if (time + scrollLead >= nextScroll) return false;
      lastPosition.current = time;
      scrollClock.current.position = time;
      scrollClock.current.time = time + scrollLead;
      animator.current?.update(time, playing);
      followRows.current?.(time);
      if (inkFrames) for (const draw of inkFrames) draw(time);
      paintFade(time);
      if (gap) countdown.current?.(time);
      return true;
    });
  }, [clock, playing, lyrics, inkFrames, gap, following, holdScroll, placingCue, cueLine, offset,
    lyricTime, boundaries, scrollLead, voiceBoundaries, paintFade]);
  const rowTime = !holdScroll && !cueLine ? followBoundary : lineClock(boundaries, lyricTime);
  const gapStart = gap?.start;
  const renderRows = useMemo(() => createLyricRows({
    lyrics, ends, gaps, waiting, countdown, rightToLeft,
    textBlur: settings.lyrics_text_blur !== false,
    reduceMotion: settings.reduce_motion, songVoices, captions, compact, showSections, reviewQuotes: reviewQuotes || settings.lyrics_interactive_menu,
    lineActions, highlighter, inkFrames, appleStyle, markerStarts,
  }), [lyrics, ends, gaps, rightToLeft, settings.lyrics_text_blur, settings.reduce_motion, songVoices,
    captions, compact, showSections, reviewQuotes, settings.lyrics_interactive_menu, lineActions, highlighter, inkFrames, appleStyle, markerStarts]);
  const rows = useMemo(() => renderRows({
    distant, provisional, rowTime, scrollBoundary, active, primary, gapStart, voiceLead, voiceTime, fading,
  }), [renderRows, distant, provisional, rowTime, scrollBoundary, active, primary, gapStart,
    voiceLead, voiceTime, fading, tuning.key]);
  // Children subscribe in layout effects. Paint after every commit so a
  // newly visible row also gets the current position during a paused seek.
  useLayoutEffect(() => {
    if (inkFrames) for (const draw of inkFrames) draw(lyricTime);
  });
  if (lyrics.instrumental) return <InstrumentalMessage lyrics={lyrics} settings={settings} />;
  return (
    <div
      className={`lyrics-display ${compact ? "compact" : ""} ${footerMode !== "off" ? "has-pinned-footer" : ""} ${!lyrics.synced ? "static-lyrics" : ""} ${settings.reduce_motion ? "reduce-motion" : ""} ${settings.lyrics_simple ? "simple-lyrics" : ""} ${settings.lyrics_right_align ? "lyrics-right" : ""} ${!!settings.lyrics_flip_duet !== rightToLeft ? "lyrics-flip-duet" : ""} ${settings.lyrics_wide_duet === false ? "" : "lyrics-wide-duet"} ${lyrics.synced && settings.lyrics_line_hover ? "lyrics-line-hover" : ""} ${hasDuet ? "has-duet" : ""} ${settings.lyrics_minimal && !compact ? "minimal" : ""} ${highlighter ? "highlighter" : ""} ${settings.lyrics_keep_overlaps !== false ? "keep-overlaps" : ""} ${lyrics.synced && lyrics.lines.length && lyricTime >= lastEnd ? "all-sung" : ""} ${settings.lyrics_credits_follow && creditsRight ? "credits-right" : ""}`}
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
      {pinnedLine !== undefined && <div ref={pinnedLayer} className="lyric-pinned-sections" aria-hidden="true">
        <SectionHeading line={lyrics.lines[pinnedLine]} voices={songVoices?.[pinnedLine]?.headingVoices} />
      </div>}
      <div
        className="lyric-scroll"
        data-at-end={atEnd}
        onScroll={(event) => {
          drawPinned.current?.();
          const node = event.currentTarget;
          const writersEnd = hasScrollingWriters ? scrollingCredits.current : null;
          const bounds = scrollBounds.current;
          let end = bounds?.end ?? node.scrollHeight - node.clientHeight;
          const pending = writtenTop.current;
          writtenTop.current = undefined;
          let top = following && !bounds?.beforeCredits && pending !== undefined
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
            ref={scrollingCredits}>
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
            className={settings.liquid_glass ? "follow-lyrics glass-follow" : "follow-lyrics"}
            title="Return to current lyric"
            aria-label="Return to current lyric"
            onMouseDown={preventDefault}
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
