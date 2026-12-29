import { clamp01 } from "./unit-interval";
import { focusWithoutScroll } from "./focus";
import { listen, preventDefault } from "./listen";
import { memo, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, type UIEventHandler } from "react";
import { createPortal } from "./host-dom";

const REVEAL_DISTANCE = 280;
const MIN_THUMB_HEIGHT = 24;
const EDGE_FADE_HEIGHT = 12;

// Each property belongs to this effect. Reset its cached value on reattachment.
function pixelWriter(element: HTMLElement, property: string) {
  let previous: number | undefined;
  return (value: number) => {
    if (value === previous) return;
    element.style.setProperty(property, `${value}px`);
    previous = value;
  };
}

export const OverlayScrollbar = memo(function OverlayScrollbar({ scroll, label, browse, edgeSelector, contentKey, alignTo, observeContent = false, fadeEdges = false }: {
  scroll: RefObject<HTMLDivElement | null>;
  label: string;
  browse?(): void;
  edgeSelector?: string;
  contentKey?: unknown;
  alignTo?: string;
  observeContent?: boolean;
  fadeEdges?: boolean;
}) {
  const [edge, setEdge] = useState<HTMLElement | null>(null);
  const thumb = useRef<HTMLInputElement>(null);
  const syncThumb = useRef<() => void>(undefined);
  const refreshContent = useRef<() => void>(undefined);

  useLayoutEffect(() => {
    if (!edgeSelector) return;
    const node = scroll.current;
    setEdge(node?.closest<HTMLElement>(edgeSelector) ?? node?.parentElement ?? null);
  }, [scroll, edgeSelector]);

  useLayoutEffect(() => {
    const rail = thumb.current;
    const area = rail?.parentElement;
    const view = rail?.ownerDocument.defaultView;
    if (!rail || !area || !view) return;

    let frame = 0;
    let clientX = 0;
    let clientY = 0;
    const reveal = () => {
      frame = 0;
      const { right, top, bottom } = rail.getBoundingClientRect();
      const distance = right - clientX;
      const near = distance >= 0 && distance <= REVEAL_DISTANCE && clientY >= top && clientY <= bottom;
      if (near === rail.hasAttribute("data-near-edge")) return;
      if (near) syncThumb.current?.();
      rail.toggleAttribute("data-near-edge", near);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || rail.hidden || rail.hasAttribute("data-dragging")) return;
      clientX = event.clientX;
      clientY = event.clientY;
      if (!frame) frame = view.requestAnimationFrame(reveal);
    };
    const leave = () => {
      view.cancelAnimationFrame(frame);
      frame = 0;
      rail.removeAttribute("data-near-edge");
    };
    const detach = [
      listen(area, "pointerenter", move),
      listen(area, "pointermove", move, { passive: true }),
      listen(area, "pointerleave", leave),
    ];
    return () => {
      for (const remove of detach) remove();
      leave();
    };
  }, [edge]);

  // The same scroller can show a new song or search. Refresh its geometry
  // before paint. A replacement effect measures its own nodes below.
  useLayoutEffect(() => { refreshContent.current?.(); }, [contentKey]);
  useLayoutEffect(() => {
    const node = scroll.current;
    const rail = thumb.current;
    const area = rail?.parentElement;
    if (!node || !rail || !area) return;
    const fadeStart = pixelWriter(node, "--scroll-fade-start");
    const fadeEnd = pixelWriter(node, "--scroll-fade-end");
    const railTop = pixelWriter(rail, "--overlay-scroll-top");
    const railHeight = pixelWriter(rail, "--overlay-scroll-height");
    const thumbSize = pixelWriter(rail, "--overlay-scroll-thumb-height");
    let extent = 0;
    let thumbHeight = 0;
    let drag: { pointerId: number; top: number; travel: number; grabOffset: number; detach: (() => void)[] } | undefined;
    const position = () => {
      const top = node.scrollTop;
      if (extent > 0 && !drag) rail.valueAsNumber = Math.max(0, Math.min(100, top / extent * 100));
      if (fadeEdges && extent > 1) {
        fadeStart(Math.max(0, Math.min(EDGE_FADE_HEIGHT, top)));
        fadeEnd(Math.max(0, Math.min(EDGE_FADE_HEIGHT, extent - top)));
      }
    };
    const measure = () => {
      const { scrollHeight, clientHeight } = node;
      extent = scrollHeight - clientHeight;
      if (fadeEdges) node.toggleAttribute("data-scroll-fade", extent > 1);
      if (extent <= 1) {
        if (!rail.hidden) rail.hidden = true;
        return;
      }

      // The rail can sit at the page edge while the scroller ends above a pinned footer.
      const anchor = area.getBoundingClientRect();
      const viewport = node.getBoundingClientRect();
      const scale = anchor.height / area.offsetHeight || 1;
      const border = node.clientTop;
      const top = (viewport.top - anchor.top) / scale + border - area.clientTop;
      const viewportStart = Math.max(0, top);
      const areaHeight = area.clientHeight;
      const viewportEnd = Math.min(areaHeight, top + clientHeight);
      // Match the top and bottom insets when the rail is at the lyrics page edge.
      const inset = Math.max(viewportStart, areaHeight - viewportEnd);
      const symmetric = edge && inset * 2 < areaHeight;
      let start = symmetric ? inset : viewportStart;
      let end = symmetric ? areaHeight - inset : viewportEnd;
      if (alignTo) {
        for (const first of node.querySelectorAll<HTMLElement>(alignTo)) {
          if (!first.offsetHeight) continue;
          // Rebase to the top of the content so scrolling never moves the track itself.
          const gap = Math.max(0, (first.getBoundingClientRect().top - viewport.top) / scale + node.scrollTop - border);
          if (gap * 2 + MIN_THUMB_HEIGHT < end - start) {
            start += gap;
            end -= gap;
          }
          break;
        }
      }
      railTop(start);
      railHeight(Math.max(0, end - start));
      if (rail.hidden) rail.hidden = false;
      const height = rail.clientHeight;
      if (height <= 0) {
        rail.hidden = true;
        return;
      }
      thumbHeight = Math.min(height, Math.max(MIN_THUMB_HEIGHT, height * clientHeight / scrollHeight));
      position();
      thumbSize(thumbHeight);
    };
    const wheel = (event: WheelEvent) => {
      preventDefault(event);
      browse?.();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1;
      node.scrollTop += event.deltaY * scale;
    };
    const dragTo = (event: PointerEvent) => {
      if (drag?.pointerId !== event.pointerId) return;
      const ratio = clamp01((event.clientY - drag.top - drag.grabOffset) / drag.travel);
      browse?.();
      rail.valueAsNumber = ratio * 100;
      node.scrollTo({ top: ratio * extent, behavior: "instant" });
    };
    const startDrag = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary || drag || rail.hidden || extent <= 0) return;
      const bounds = rail.getBoundingClientRect();
      const visibleThumb = thumbHeight * bounds.height / rail.clientHeight;
      const travel = bounds.height - visibleThumb;
      if (!(travel > 0)) return;
      const thumbTop = node.scrollTop / extent * travel;
      const withinThumb = event.clientY - bounds.top - thumbTop;
      const grabOffset = withinThumb >= 0 && withinThumb <= visibleThumb ? withinThumb : visibleThumb / 2;
      preventDefault(event);
      focusWithoutScroll(rail);
      rail.setPointerCapture(event.pointerId);
      drag = {
        pointerId: event.pointerId,
        top: bounds.top,
        travel,
        grabOffset,
        detach: [
          listen(rail, "pointermove", dragTo),
          listen(rail, "pointerup", endDrag),
          listen(rail, "pointercancel", endDrag),
          listen(rail, "lostpointercapture", endDrag),
        ],
      };
      rail.setAttribute("data-dragging", "");
      dragTo(event);
    };
    const endDrag = (event?: PointerEvent) => {
      if (!drag || (event && event.pointerId !== drag.pointerId)) return;
      const { pointerId, detach } = drag;
      drag = undefined;
      for (const remove of detach) remove();
      if (rail.hasPointerCapture(pointerId)) rail.releasePointerCapture(pointerId);
      rail.removeAttribute("data-dragging");
      position();
    };
    // The lyrics rail is hidden until approached. Avoid forcing another layout
    // for its thumb on every intermediate window size. Pointer entry still
    // measures immediately, so dragging always uses the current bounds.
    const lyrics = node.classList.contains("lyric-scroll");
    // Updating an invisible range thumb dirties layout during every spring frame.
    // Catch up when approached, focused, or when scrolling settles.
    const onScroll = () => {
      if (lyrics && !fadeEdges && !rail.matches("[data-near-edge], :hover, :focus-visible")) return;
      position();
    };
    if (lyrics) syncThumb.current = position;
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    const measureAfterResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(measure, 180);
    };
    const resize = new ResizeObserver(() => {
      if (!lyrics || drag) measure();
      else measureAfterResize();
    });
    resize.observe(node);
    resize.observe(area);
    let children: MutationObserver | undefined;
    if (observeContent) {
      for (const child of node.children) resize.observe(child);
      const updateChildren = (records: MutationRecord[]) => {
        // Apply changes in order so moves and reinsertion keep the final subscriptions.
        for (const { removedNodes, addedNodes } of records) {
          for (const child of removedNodes) if (child.nodeType === 1) resize.unobserve(child as Element);
          for (const child of addedNodes) if (child.nodeType === 1) resize.observe(child as Element);
        }
        measure();
      };
      const observer = new MutationObserver(updateChildren);
      observer.observe(node, { childList: true });
      children = observer;
      refreshContent.current = () => {
        endDrag();
        // Consume pending changes now so the observer does not measure twice.
        updateChildren(observer.takeRecords());
      };
    } else {
      refreshContent.current = () => {
        endDrag();
        measure();
        // Preserve the follow-up measurement after the new lyrics settle.
        if (lyrics) measureAfterResize();
      };
    }
    const detach = [
      listen(node, "scroll", onScroll, { passive: true }),
      listen(rail, "pointerenter", measure),
      listen(rail, "wheel", wheel, { passive: false }),
      listen(rail, "pointerdown", startDrag),
      listen(node.ownerDocument.fonts, "loadingdone", measure),
    ];
    if (lyrics) detach.push(listen(rail, "focus", position), listen(node, "scrollend", position));
    measure();
    return () => {
      resize.disconnect();
      clearTimeout(resizeTimer);
      children?.disconnect();
      refreshContent.current = undefined;
      syncThumb.current = undefined;
      for (const remove of detach) remove();
      endDrag();
      if (fadeEdges) node.removeAttribute("data-scroll-fade");
    };
  }, [edge, scroll, alignTo, observeContent, fadeEdges, browse]);

  const rail = <input ref={thumb} type="range" className="overlay-scrollbar" aria-label={label}
    min={0} max={100} step="any" defaultValue={0} onInput={(event) => {
      const node = scroll.current;
      if (!node) return;
      browse?.();
      node.scrollTop = event.currentTarget.valueAsNumber / 100 * (node.scrollHeight - node.clientHeight);
    }} />;
  return edgeSelector ? edge && createPortal(rail, edge) : rail;
});

export function SettingsScrollArea({ scroll, label, contentKey, onScroll, children }: {
  scroll: RefObject<HTMLDivElement | null>;
  label: string;
  contentKey?: string;
  onScroll?: UIEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  return <div className="settings-scroll-frame">
    <div className="lyrics-settings-scroll overlay-scroll-content" ref={scroll} onScroll={onScroll}>{children}</div>
    <OverlayScrollbar scroll={scroll} label={label} contentKey={contentKey}
      alignTo=".lyrics-settings-group, .settings-source-card" observeContent fadeEdges />
  </div>;
}
