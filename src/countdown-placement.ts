import { useLayoutEffect, useRef } from "react";

export function useCountdownPlacement(docked: boolean, trackId: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const clock = ref.current;
    const page = clock?.closest<HTMLElement>(".lyrics-page");
    if (!clock || !page || !docked) return;
    const cities = clock.querySelector<HTMLElement>(".new-year-cities");

    function place() {
      if (!clock || !page) return;
      const album = page.querySelector<HTMLElement>(".lyrics-album");
      const details = album?.querySelector<HTMLElement>(".lyrics-details");
      const width = clock.offsetWidth;
      const height = clock.offsetHeight;
      if (cities?.offsetWidth) {
        cities.style.setProperty("--city-scale", String(Math.min(1, width / cities.offsetWidth)));
      }
      if (!album || !width || !height || page.matches(".narrow, .no-artwork") || !album.offsetWidth) {
        delete clock.dataset.dock;
        return;
      }
      const gap = 24;
      const maxScale = 2.2;
      let x: number, y: number, scale: number;
      if (page.classList.contains("canvas-lyrics") && details?.offsetWidth) {
        // Use layout offsets so the fullscreen controls' animated lift is applied only once.
        const right = page.classList.contains("artwork-right");
        const edge = right ? page.clientWidth - details.offsetLeft - details.offsetWidth : details.offsetLeft;
        const body = page.querySelector<HTMLElement>(".lyrics-body");
        const boundary = body?.offsetWidth
          ? right ? page.clientWidth - body.offsetLeft - body.offsetWidth : body.offsetLeft
          : page.clientWidth / 2;
        const available = boundary - edge - gap;
        const text = Math.max(0, ...Array.from(details.children, row => (row as HTMLElement).offsetWidth));
        scale = Math.min(maxScale, available / width, page.clientHeight * 0.32 / height);
        const beside = text + gap + width * scale <= available;
        const distance = beside ? edge + text + gap + (available - text - gap - width * scale) / 2 : edge;
        x = right ? page.clientWidth - distance - width * scale : distance;
        y = details.offsetTop + (beside ? details.offsetHeight : -gap) - height * scale;
        clock.dataset.dock = "canvas";
      } else {
        const bottom = album.offsetTop + album.offsetHeight;
        const room = page.clientHeight - bottom;
        scale = Math.min(maxScale, (album.offsetWidth - gap) / width, (room - gap) / height);
        if (scale < 0.65) {
          delete clock.dataset.dock;
          return;
        }
        x = album.offsetLeft + (album.offsetWidth - width * scale) / 2;
        y = bottom + (room - height * scale) / 2;
        clock.dataset.dock = "cover";
      }
      clock.style.setProperty("--clock-x", x + "px");
      clock.style.setProperty("--clock-y", y + "px");
      clock.style.setProperty("--clock-scale", String(scale));
    }

    const resize = new ResizeObserver(place);
    function observe() {
      if (!page || !clock) return;
      resize.disconnect();
      resize.observe(page);
      resize.observe(clock);
      if (cities) resize.observe(cities);
      page.querySelectorAll(".lyrics-album, .lyrics-body, .lyrics-details, .lyrics-title, .lyrics-artists")
        .forEach(node => resize.observe(node));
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
      delete clock.dataset.dock;
    };
  }, [docked, trackId]);
  return ref;
}
