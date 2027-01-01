import { useLayoutEffect, useRef } from "react";
import { changedTreeMatches } from "./enhancements/dom";

const layoutParts = ".lyrics-album, .lyrics-media, .cover, .lyrics-canvas-cover, .lyrics-details, .lyrics-title, .lyrics-artists, .lyrics-body";

/** Seats the clock along the top of a Canvas, or at the foot of a cover. Over a
 *  cover it also finds the spot under the title it moves to while the full
 *  screen controls need the artwork. */
export function useCountdownPlacement(docked: boolean, trackId: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const clock = ref.current;
    const page = clock?.closest<HTMLElement>(".lyrics-page");
    if (!clock || !page || !docked) return;

    const shade = page.querySelector<HTMLElement>(":scope > .new-year-shade");
    const parts = shade ? [clock, shade] : [clock];
    // A popout keeps painting while Spotify's own window is hidden.
    const view = page.ownerDocument.defaultView ?? window;
    let frame = 0;

    function set(values: Record<string, number>) {
      for (const part of parts)
        for (const [name, value] of Object.entries(values))
          part.style.setProperty(`--clock-${name}`, value + "px");
    }
    function mark(name: string, value?: string) {
      for (const part of parts) {
        if (value === undefined) delete part.dataset[name];
        else part.dataset[name] = value;
      }
    }

    function place() {
      frame = 0;
      if (!clock || !page) return;
      const album = page.querySelector<HTMLElement>(".lyrics-album");
      const centred = page.classList.contains("instrumental-canvas");
      const canvas = centred || page.classList.contains("canvas-lyrics");
      const art = page.querySelector<HTMLElement>(
        canvas ? ".lyrics-canvas-cover" : ".lyrics-media > .cover",
      );
      if (!album || !art?.offsetWidth || page.matches(".narrow, .no-artwork")) {
        mark("dock");
        return;
      }
      const pageW = page.clientWidth;
      const pageH = page.clientHeight;
      const outer = page.getBoundingClientRect();
      const zoom = outer.width / page.offsetWidth || 1;
      if (canvas) {
        const details = album.querySelector<HTMLElement>(".lyrics-details");
        const right = page.classList.contains("artwork-right");
        const inset = details
          ? (right
              ? pageW - details.offsetLeft - details.offsetWidth
              : details.offsetLeft) + 6.4
          : 28;
        const edge = centred ? 28 : inset;
        const body = page.querySelector<HTMLElement>(".lyrics-body");
        let room = pageW * 0.44 - edge;
        if (centred) room = pageW * 0.5;
        else if (body?.offsetWidth)
          room =
            (right
              ? pageW - body.offsetLeft - body.offsetWidth
              : body.offsetLeft) -
            edge -
            24;
        const width = Math.max(220, Math.min(room, pageW * 0.4, pageH * 0.95));
        // Side by side, the city names would be too small to read here.
        const compact = width < 500;
        set({
          edge: centred ? (pageW - width) / 2 : edge,
          width,
          top: Math.min(48, Math.max(20, edge)),
          size: centred
            ? Math.min(pageW * 0.045, pageH * 0.055, 64)
            : compact
              ? Math.min(44, width / 8)
              : width / 11,
        });
        mark(
          "compact",
          compact && !centred ? (width < 370 ? "tight" : "") : undefined,
        );
        mark("dock", "canvas");
        return;
      }
      const cover = art.getBoundingClientRect();
      const width = cover.width / zoom;
      const coverBottom = (cover.bottom - outer.top) / zoom;
      const size = Math.min(width / 8, 92);
      set({
        edge: (cover.left - outer.left) / zoom,
        width,
        cover: (cover.top - outer.top) / zoom,
        bottom: pageH - coverBottom + width * 0.05,
        size,
      });
      mark("compact");
      mark("dock", "cover");
      const below = album.offsetTop + album.offsetHeight;
      const room = pageH - below;
      const away = Math.min(size, room / 3.4);
      const top = below + Math.min(away * 0.7, (room - away * 2.5) / 2);
      const from = coverBottom - width * 0.05 - clock.offsetHeight;
      clock.style.setProperty("--clock-away", top - from + "px");
      clock.style.setProperty("--clock-away-scale", String(away / size));
      clock.style.setProperty("--clock-away-shown", away < 24 ? "0" : "1");
    }

    const schedule = () => {
      if (!frame) frame = view.requestAnimationFrame(place);
    };
    const resize = new ResizeObserver(schedule);
    function observe() {
      if (!page) return;
      resize.disconnect();
      resize.observe(page);
      if (clock) resize.observe(clock);
      page.querySelectorAll(layoutParts).forEach((node) => resize.observe(node));
      changes.disconnect();
      changes.observe(page, { childList: true, attributeFilter: ["class"] });
      const album = page.querySelector(".lyrics-album");
      if (album) changes.observe(album, { childList: true, subtree: true });
    }
    const changes = new MutationObserver(records => {
      // Adding a queued video cannot move the clock. ResizeObserver handles
      // size changes inside the existing title, details and artwork.
      if (!records.some(record => record.type === "attributes" || changedTreeMatches(record, layoutParts))) return;
      observe();
      schedule();
    });
    observe();
    place();
    return () => {
      view.cancelAnimationFrame(frame);
      resize.disconnect();
      changes.disconnect();
    };
  }, [docked, trackId]);
  return ref;
}
