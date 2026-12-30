import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Lyrics } from "./types";
import { type Settings } from "../settings";

// Every line remains a seek target. Zero means plain text with natural
// height until the row has been near enough to measure its animated words.
export function useDistantRows(scroll: { current: HTMLDivElement | null }, lyrics: Lyrics, settings: Settings,
  reflow: { current: ((shift: number, refreshed?: boolean) => void) | undefined }, provisional: boolean, enabled: boolean) {
  const [revision, refresh] = useState(0);
  const measuredRevision = useRef(0);
  const layout = useMemo(() => ({}), [lyrics, enabled, revision, settings.lyric_size, settings.lyric_font,
    settings.lyrics_font_enabled, settings.lyrics_wide_duet, settings.lyrics_animator, settings.lyrics_simple,
    settings.lyrics_highlighter]);
  const [snapshot, setSnapshot] = useState<{ layout: object; heights: readonly (number | undefined)[] }>();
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
    const heights = new Array<number | undefined>(rows.length);
    const distant = new Array<number | undefined>(rows.length);
    let published = false;
    let live = true;
    const publish = () => {
      published = true;
      setSnapshot({ layout, heights: distant.slice() });
    };
    // Leave room for fast scrolling and the marker's first measurement.
    // Active vocals also stay mounted independently of this window.
    const visibility = new view.IntersectionObserver(entries => {
      if (!live) return;
      // Publish even an empty first window to retire provisional rows.
      let changed = !published;
      for (const entry of entries) {
        const index = indices.get(entry.target)!;
        const next = entry.isIntersecting ? undefined : heights[index] ?? 0;
        if (distant[index] === next) continue;
        distant[index] = next;
        changed = true;
      }
      if (changed) publish();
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
        const index = indices.get(row)!;
        const previous = heights[index];
        if (!height || height === previous) continue;
        if (row === rows[0] && previous) settle();
        if (previous && !resizeTimer) {
          resized = true;
          if ((row as HTMLElement).offsetTop + height <= container.scrollTop) shift += height - previous;
        }
        heights[index] = height;
        if (distant[index] !== undefined) {
          distant[index] = height;
          changed = true;
        }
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
