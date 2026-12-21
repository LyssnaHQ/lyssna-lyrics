import { useLayoutEffect, useRef } from "react";

export function useCountdownPlacement(docked: boolean, trackId: string, exiting: boolean, spotlight: boolean, motion: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const origin = useRef<{ dial: DOMRect; details?: HTMLElement; top?: number } | null>(null);
  useLayoutEffect(() => {
    const clock = ref.current;
    const page = clock?.closest<HTMLElement>(".lyrics-page");
    if (!clock || !page || !docked) return;
    const cities = clock.querySelector<HTMLElement>(".new-year-cities");
    const dial = clock.querySelector<HTMLElement>(".new-year-dial");
    const face = clock.querySelector<HTMLElement>(".new-year-face");

    function clearCanvas() {
      page?.style.removeProperty("--canvas-countdown-space");
      clock?.removeAttribute("data-cities-first");
    }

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
        clearCanvas();
        delete clock.dataset.dock;
        return;
      }
      const gap = 24;
      const maxScale = 2.2;
      let x: number, y: number, scale: number;
      const canvas = album.querySelector<HTMLElement>(":scope > .lyrics-canvas-cover");
      if (page.classList.contains("canvas-lyrics") && canvas?.offsetWidth && details?.offsetWidth) {
        // Compare the two rows before scaling long city lists to fit.
        const rowWidth = dial && face ? face.offsetLeft + face.offsetWidth - dial.offsetLeft : 0;
        clock.toggleAttribute("data-cities-first", !!cities && cities.offsetWidth <= rowWidth);
        const right = page.classList.contains("artwork-right");
        const edge = details.offsetLeft + (right ? details.offsetWidth : 0);
        const room = right ? edge - canvas.offsetLeft : canvas.offsetLeft + canvas.offsetWidth - edge;
        scale = Math.min(maxScale, (room - gap) / width, page.clientHeight * 0.32 / height);
        x = right ? edge - width * scale : edge;
        y = 0;
        page.style.setProperty("--canvas-countdown-space", height * scale + gap + "px");
        clock.dataset.dock = "canvas";
      } else {
        clearCanvas();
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
      if (face) resize.observe(face);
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
      clearCanvas();
      delete clock.dataset.dock;
    };
  }, [docked, trackId]);

  useLayoutEffect(() => {
    const clock = ref.current;
    const previous = origin.current;
    origin.current = null;
    if (!clock || !motion || clock.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (exiting) {
      const dial = clock.querySelector(".new-year-dial")?.getBoundingClientRect();
      const details = clock.dataset.dock === "canvas"
        ? clock.closest(".lyrics-page")?.querySelector<HTMLElement>(".lyrics-album .lyrics-details") ?? undefined
        : undefined;
      if (dial?.width) origin.current = { dial, details, top: details?.getBoundingClientRect().top };
      return;
    }
    if (!previous || !spotlight) return;
    const { dial, details, top } = previous;
    const target = clock.getBoundingClientRect();
    if (!target.width) return;
    const dx = dial.left + dial.width / 2 - target.left - target.width / 2;
    const dy = dial.top + dial.height / 2 - target.top - target.height / 2;
    const timing = { duration: 700, easing: "cubic-bezier(.22,.75,.2,1)" };
    const slide = clock.animate([
      { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(${dial.width / target.width})` },
      { transform: "translate(-50%, -50%) translate(0px, 0px) scale(1)" },
    ], timing);
    const settle = details?.isConnected && top !== undefined ? details.animate([
      { transform: `translateY(${top - details.getBoundingClientRect().top}px)` },
      { transform: "translateY(0px)" },
    ], timing) : undefined;
    return () => {
      slide.cancel();
      settle?.cancel();
    };
  }, [exiting, spotlight, motion]);
  return ref;
}
