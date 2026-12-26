import { useLayoutEffect, useRef, useState } from "react";
import type { Place } from "./world-midnights";

type CityRow = { ids: number[]; scale: number };

// Measure in layout pixels. The clock, timeline and city rows share the
// outer Canvas transform, so it must not enter the fit calculation.
function cityRows(clock: HTMLElement, places: Place[]): CityRow[] {
  const bar = clock.querySelector<HTMLElement>(".new-year-world");
  const row = clock.querySelector<HTMLElement>(".new-year-places");
  if (!bar?.offsetWidth || !row) return [];
  const width = parseFloat(getComputedStyle(bar).width);
  const gap = parseFloat(getComputedStyle(row).columnGap);
  const widths: number[] = [];
  clock.querySelectorAll<HTMLElement>(".new-year-places > .new-year-place").forEach(node => {
    widths[Number(node.dataset.place)] = parseFloat(getComputedStyle(node).width);
  });

  if (places.some((_, i) => !widths[i])) return [];
  return arrangeCities(places, widths, width, gap);
}

function arrangeCities(places: Place[], widths: number[], width: number, gap: number) {
  const rows: CityRow[] = [];
  const shown = places.map(() => 0);
  const ids = places.map((_, i) => i);
  // Give long names first choice of a short companion. Allow repeated
  // countries when a time zone has only one flag or other flags won't fit.
  ids.sort((a, b) => widths[a] - widths[b]);
  for (let i = ids.length - 1; i >= 0; i--) {
    const first = ids[i];
    if (shown[first]) continue;
    const group = [first];
    const flags = new Set([places[first].Flag]);
    let used = widths[first];
    const candidates = ids.filter(id => id !== first);
    while (candidates.length) {
      const room = width / 0.82 - used - gap;
      // Reserve space for as many short names as possible. A longer name
      // can replace the last one only if it preserves that count.
      let spare = room;
      let count = 0;
      for (const id of candidates) {
        if (!(widths[id] <= spare)) break;
        spare -= widths[id] + gap;
        count++;
      }
      if (!count) break;
      const limit = Math.min(room, widths[candidates[count - 1]] + spare + gap);
      // Candidates stay in width order. Keep the first on a tie.
      let best = 0;
      let repeat = flags.has(places[candidates[0]].Flag);
      const target = width - used - gap;
      for (let j = 1; j < candidates.length; j++) {
        const id = candidates[j];
        if (j >= count && widths[id] > limit) break;
        const previous = candidates[best];
        const seen = flags.has(places[id].Flag);
        const order = Number(seen) - Number(repeat) || shown[id] - shown[previous] ||
          Math.abs(target - widths[id]) - Math.abs(target - widths[previous]);
        if (order < 0) {
          best = j;
          repeat = seen;
        }
      }
      const next = candidates[best];
      candidates.splice(best, 1);
      group.push(next);
      flags.add(places[next].Flag);
      used += gap + widths[next];
    }
    for (const id of group) shown[id]++;
    rows.push({ ids: group, scale: Math.min(1.12, width / used) });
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
  const [layout, setLayout] = useState<{ places: Place[]; rows: CityRow[] }>();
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
        const rows = cityRows(clock, places);
        if (!rows.length) return;
        setLayout(old => old?.places === places && old.rows.length === rows.length &&
          old.rows.every((row, i) => row.scale === rows[i].scale && row.ids.join() === rows[i].ids.join()) ? old : { places, rows });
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
      // On wide Canvas layouts the percentage is a ceiling.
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
  const rows = layout && layout.places === places ? layout.rows : places?.map((_, i) => ({ ids: [i], scale: 1 })) ?? [];
  return { ref, rows };
}
