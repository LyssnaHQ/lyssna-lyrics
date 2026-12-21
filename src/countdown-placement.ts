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
      const canvas = album.querySelector<HTMLElement>(":scope > .lyrics-canvas-cover");
      if (page.classList.contains("canvas-lyrics") && canvas?.offsetWidth && details?.offsetWidth) {
        // Use layout offsets so the fullscreen controls' animated lift is applied only once.
        scale = Math.min(maxScale, (canvas.offsetWidth - 2 * gap) / width, page.clientHeight * 0.32 / height);
        x = canvas.offsetLeft + (canvas.offsetWidth - width * scale) / 2;
        y = details.offsetTop - gap - height * scale;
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
      page.querySelectorAll(".lyrics-album, .lyrics-canvas-cover, .lyrics-details")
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
