import { useLayoutEffect, useRef, useState } from "react";
import type { Place } from "./world-midnights";

// Read unscaled widths, including flags, before the Canvas stack is transformed.
function cityRows(clock: HTMLElement, available: number, places: Place[]) {
  const row = clock.querySelector<HTMLElement>(".new-year-places");
  if (!row) return [];
  const gap = parseFloat(getComputedStyle(row).columnGap);
  const widths: number[] = [];
  clock.querySelectorAll<HTMLElement>(".new-year-place").forEach(node => {
    widths[Number(node.dataset.place)] = node.offsetWidth;
  });

  // Give every city a turn. Keep previously shown cities available so a
  // country with a short list can still accompany one with a long list.
  const shown = places.map(() => 0);
  const last = places.map(() => -1);
  const ids = places.map((_, i) => i);
  function fitRow(first: number) {
    const room = available - widths[first] - gap;
    const candidates = ids
      .filter(i => places[i].Flag !== places[first].Flag && widths[i] <= room)
      .sort((a, b) => shown[a] - shown[b] || last[a] - last[b]);

    // A long second name can block a pair of shorter names. Try every
    // distinct-flag pair before settling for a single companion.
    for (let i = 0; i < candidates.length; i++) {
      const second = candidates[i];
      for (let j = i + 1; j < candidates.length; j++) {
        const third = candidates[j];
        if (places[second].Flag !== places[third].Flag &&
            widths[second] + gap + widths[third] <= room) {
          return [first, second, third];
        }
      }
    }
    return candidates.length ? [first, candidates[0]] : [first];
  }

  const rows: number[][] = [];
  for (const first of ids) {
    if (shown[first]) continue;
    const indices = fitRow(first);
    for (const id of indices) {
      shown[id]++;
      last[id] = rows.length;
    }
    rows.push(indices);
  }
  return rows;
}

// Both containers share a bottom edge. Layout offsets ignore our translations.
function stackCanvasRows(details: HTMLElement, clock: HTMLElement, available: number) {
  const split = available < details.offsetWidth;
  if (split) {
    details.style.setProperty("--canvas-song-width", (details.offsetWidth - available - 12) + "px");
    details.dataset.besideClock = "";
  }
  const metadata = split ? [] : Array.from(details.querySelectorAll<HTMLElement>(".lyrics-title, .lyrics-artists"));
  const countdown = Array.from(clock.querySelectorAll<HTMLElement>(":scope > *"));
  function measure(node: HTMLElement, song: boolean) {
    const parent = song ? details : clock;
    const scale = song ? 1 : Math.min(1, available / Math.max(1, node.offsetWidth));
    const center = parent.offsetHeight - node.offsetTop - node.offsetHeight / 2;
    return { node, song, center, scale, width: node.offsetWidth * scale, height: node.offsetHeight * scale };
  }
  // Stack bottom up. Keep the cities and progress bar together as one group.
  const timer = countdown.reverse().map(node => measure(node, false));
  const groups = [timer, ...metadata.map(node => [measure(node, true)])];
  const width = (group: typeof timer) => Math.max(...group.map(row => row.width));
  const rows = groups.sort((a, b) => width(b) - width(a)).flat();
  let bottom = 0;
  for (const [index, row] of rows.entries()) {
    if (index) bottom += row.song && rows[index - 1].song ? 4 : 9;
    const shift = row.center - bottom - row.height / 2;
    row.node.style.setProperty("--canvas-row-shift", shift + "px");
    if (!row.song) row.node.style.setProperty("--canvas-row-scale", String(row.scale));
    bottom += row.height;
  }
  return () => {
    details.style.removeProperty("--canvas-song-width");
    delete details.dataset.besideClock;
    for (const { node } of rows) {
      node.style.removeProperty("--canvas-row-shift");
      node.style.removeProperty("--canvas-row-scale");
    }
  };
}

export function useCountdownPlacement(docked: boolean, trackId: string, places?: Place[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ places: Place[]; rows: number[][] }>();
  useLayoutEffect(() => {
    const clock = ref.current;
    const page = clock?.closest<HTMLElement>(".lyrics-page");
    if (!clock || !page || !docked) return;

    let clearRows: (() => void) | undefined;
    function place() {
      if (!clock || !page) return;
      clearRows?.();
      clearRows = undefined;
      const album = page.querySelector<HTMLElement>(".lyrics-album");
      const details = album?.querySelector<HTMLElement>(".lyrics-instrumental-details, .lyrics-details");
      delete clock.dataset.dock;
      delete clock.dataset.centred;
      let available = Math.min(page.clientWidth - 56, page.clientWidth * 0.36);
      function fitCities() {
        if (!clock || !places) return;
        const rows = cityRows(clock, available, places);
        setLayout(old => old?.places === places && old.rows.length === rows.length &&
          old.rows.every((row, i) => row.join() === rows[i].join()) ? old : { places, rows });
      }
      if (page.matches(".narrow, .no-artwork")) return;
      if (!album?.offsetWidth) return fitCities();
      const canvas = album.querySelector<HTMLElement>(
        ":scope > .lyrics-canvas-cover",
      );
      let size: number;
      if (page.matches(".canvas-lyrics, .instrumental-canvas") && canvas?.offsetWidth && details?.offsetWidth) {
        const right = page.classList.contains("artwork-right");
        const edge = right ? page.clientWidth - details.offsetLeft - details.offsetWidth : details.offsetLeft;
        const centred = page.classList.contains("instrumental-canvas");
        available = centred ? Math.min(details.offsetWidth, page.clientWidth * 0.9) : details.offsetWidth;
        // Leave room for a separate song column on wide Canvas views.
        if (!centred && available >= 560) available = Math.round(available * 0.56);
        if (centred) clock.dataset.centred = "";
        size = Math.min(available / 5, page.clientWidth * 0.06, page.clientHeight * 0.09, 92);
        clock.style.setProperty("--clock-edge", (centred ? page.clientWidth / 2 : edge) + "px");
        const bottom = page.clientHeight - details.offsetTop + (centred ? size * 0.42 : -details.offsetHeight);
        clock.style.setProperty("--clock-bottom", bottom + "px");
        clock.dataset.dock = "canvas";
      } else {
        const bottom = album.offsetTop + album.offsetHeight;
        const room = page.clientHeight - bottom;
        // The clock stands about two and a half digits tall, plus a gap on each side.
        size = Math.min(album.offsetWidth / 6, room / 3.4, 76);
        if (size < 26) return fitCities();
        available = album.offsetWidth;
        clock.style.setProperty("--clock-edge", album.offsetLeft + "px");
        clock.style.setProperty("--clock-width", album.offsetWidth + "px");
        clock.style.setProperty(
          "--clock-top",
          bottom + Math.min(size * 0.7, (room - size * 2.5) / 2) + "px",
        );
        clock.dataset.dock = "cover";
      }
      clock.style.setProperty("--clock-size", size + "px");
      // On wide Canvas layouts the percentage is a ceiling. Fit rotating
      // cities to the clock so their longest row cannot push the song away.
      const beside = clock.dataset.dock === "canvas" && !clock.hasAttribute("data-centred") && details;
      if (beside && available < beside.offsetWidth) {
        const time = clock.querySelector<HTMLElement>(".new-year-time");
        if (time?.offsetWidth) available = Math.min(available, time.offsetWidth);
      }
      fitCities();
      if (beside) {
        clearRows = stackCanvasRows(beside, clock, available);
      }
    }

    const resize = new ResizeObserver(place);
    function observe() {
      if (!page || !clock) return;
      resize.disconnect();
      resize.observe(page);
      for (const row of Array.from(clock.children)) resize.observe(row);
      clock.querySelectorAll(".new-year-place").forEach(node => resize.observe(node));
      const cities = clock.querySelector(".new-year-next");
      if (cities) changes.observe(cities, { childList: true, subtree: true });
      page
        .querySelectorAll(
          ".lyrics-album, .lyrics-canvas-cover, .lyrics-instrumental-details, .lyrics-details, .lyrics-title, .lyrics-artists",
        )
        .forEach((node) => resize.observe(node));
      place();
    }
    const changes = new MutationObserver(observe);
    changes.observe(clock, { childList: true });
    changes.observe(page, { attributes: true, attributeFilter: ["class"] });
    const album = page.querySelector(".lyrics-album");
    if (album) changes.observe(album, { childList: true, subtree: true });
    observe();
    return () => {
      resize.disconnect();
      changes.disconnect();
      clearRows?.();
    };
  }, [docked, trackId, places]);
  const rows = layout && layout.places === places ? layout.rows : places?.map((_, i) => [i]) ?? [];
  return { ref, rows };
}
