import { useLayoutEffect, useRef } from "react";

/** Seats the clock above the title on a Canvas, or under a cover's title. */
export function useCountdownPlacement(docked: boolean, trackId: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const clock = ref.current;
    const page = clock?.closest<HTMLElement>(".lyrics-page");
    if (!clock || !page || !docked) return;

    function place() {
      if (!clock || !page) return;
      const album = page.querySelector<HTMLElement>(".lyrics-album");
      const details = album?.querySelector<HTMLElement>(".lyrics-instrumental-details, .lyrics-details");
      delete clock.dataset.dock;
      delete clock.dataset.centred;
      if (!album?.offsetWidth || page.matches(".narrow, .no-artwork")) return;
      const canvas = album.querySelector<HTMLElement>(
        ":scope > .lyrics-canvas-cover",
      );
      let size: number;
      if (page.matches(".canvas-lyrics, .instrumental-canvas") && canvas?.offsetWidth && details?.offsetWidth) {
        const right = page.classList.contains("artwork-right");
        const edge = right ? page.clientWidth - details.offsetLeft - details.offsetWidth : details.offsetLeft;
        const centred = page.classList.contains("instrumental-canvas");
        if (centred) clock.dataset.centred = "";
        size = Math.min(details.offsetWidth / 5, page.clientWidth * 0.06, page.clientHeight * 0.09, 92);
        clock.style.setProperty("--clock-edge", (centred ? page.clientWidth / 2 : edge) + "px");
        clock.style.setProperty("--clock-bottom", page.clientHeight - details.offsetTop + size * 0.42 + "px");
        clock.dataset.dock = "canvas";
      } else {
        const bottom = album.offsetTop + album.offsetHeight;
        const room = page.clientHeight - bottom;
        // The clock stands about two and a half digits tall, plus a gap on each side.
        size = Math.min(album.offsetWidth / 6, room / 3.4, 76);
        if (size < 26) return;
        clock.style.setProperty("--clock-edge", album.offsetLeft + "px");
        clock.style.setProperty("--clock-width", album.offsetWidth + "px");
        clock.style.setProperty(
          "--clock-top",
          bottom + Math.min(size * 0.7, (room - size * 2.5) / 2) + "px",
        );
        clock.dataset.dock = "cover";
      }
      clock.style.setProperty("--clock-size", size + "px");
    }

    const resize = new ResizeObserver(place);
    function observe() {
      if (!page) return;
      resize.disconnect();
      resize.observe(page);
      page
        .querySelectorAll(
          ".lyrics-album, .lyrics-canvas-cover, .lyrics-instrumental-details, .lyrics-details, .lyrics-title, .lyrics-artists",
        )
        .forEach((node) => resize.observe(node));
      place();
    }
    const changes = new MutationObserver(observe);
    changes.observe(page, { attributes: true, attributeFilter: ["class"] });
    const album = page.querySelector(".lyrics-album");
    if (album) changes.observe(album, { childList: true, subtree: true });
    observe();
    return () => {
      resize.disconnect();
      changes.disconnect();
    };
  }, [docked, trackId]);
  return ref;
}
