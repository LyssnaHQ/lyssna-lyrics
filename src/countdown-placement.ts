import { useLayoutEffect, useRef, useState } from "react";
import type { Place } from "./world-midnights";

type CityRow = { ids: number[]; scale: number };

function sameNumbers(a: number[], b: number[]) {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

// Measure in layout pixels. The clock, timeline and city rows share the
// outer Canvas transform, so it must not enter the fit calculation.
function measureCities(clock: HTMLElement, places: Place[]) {
  const bar = clock.querySelector<HTMLElement>(".new-year-world");
  const row = clock.querySelector<HTMLElement>(".new-year-places");
  if (!bar?.offsetWidth || !row) return;
  const width = parseFloat(getComputedStyle(bar).width);
  const gap = parseFloat(getComputedStyle(row).columnGap);
  const widths: number[] = [];
  clock.querySelectorAll<HTMLElement>(".new-year-places > .new-year-place").forEach(node => {
    widths[Number(node.dataset.place)] = parseFloat(getComputedStyle(node).width);
  });

  if (!places.length || places.some((_, i) => !widths[i])) return;
  return { widths, width, gap };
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
  const space = details.offsetWidth;
  const split = available < space;
  if (split) {
    details.style.setProperty("--canvas-song-width", (space - available - 12) + "px");
    details.dataset.besideClock = "";
  }
  function measure(node: HTMLElement, parentHeight: number, song: boolean) {
    const { offsetWidth, offsetHeight, offsetTop } = node;
    const scale = song ? 1 : Math.min(1, available / Math.max(1, offsetWidth));
    const center = parentHeight - offsetTop - offsetHeight / 2;
    return { node, song, center, scale, width: offsetWidth * scale, height: offsetHeight * scale };
  }
  // Stack bottom up. Keep the cities and progress bar together as one group.
  const height = clock.offsetHeight;
  const rows = Array.from(clock.querySelectorAll<HTMLElement>(":scope > *"), node => measure(node, height, false)).reverse();
  if (!split) {
    const songHeight = details.offsetHeight;
    const clockWidth = Math.max(...rows.map(row => row.width));
    for (const node of details.querySelectorAll<HTMLElement>(".lyrics-title, .lyrics-artists")) {
      rows.push(measure(node, songHeight, true));
    }
    const width = (row: typeof rows[number]) => row.song ? row.width : clockWidth;
    rows.sort((a, b) => width(b) - width(a));
  }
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
    let previous: ReturnType<typeof measureCities>;
    function place() {
      if (!clock || !page) return;
      clearRows?.();
      clearRows = undefined;
      const album = page.querySelector<HTMLElement>(".lyrics-album");
      const details = album?.querySelector<HTMLElement>(".lyrics-instrumental-details, .lyrics-details");
      delete clock.dataset.dock;
      delete clock.dataset.centred;
      let available: number;
      function fitCities() {
        if (!clock || !places) return;
        // Song and artwork resizes can leave every city measurement unchanged.
        const measured = measureCities(clock, places);
        if (!measured) return;
        const { width, widths, gap } = measured;
        if (previous && previous.width === width && previous.gap === gap && sameNumbers(widths, previous.widths)) return;
        previous = measured;
        const rows = arrangeCities(places, widths, width, gap);
        setLayout(old => old?.places === places && old.rows.length === rows.length &&
          old.rows.every((row, i) => row.scale === rows[i].scale && sameNumbers(row.ids, rows[i].ids)) ? old : { places, rows });
      }
      if (page.matches(".narrow, .no-artwork")) return;
      const albumWidth = album?.offsetWidth;
      if (!album || !albumWidth) return fitCities();
      const canvas = album.querySelector<HTMLElement>(
        ":scope > .lyrics-canvas-cover",
      );
      let size: number;
      if (page.matches(".canvas-lyrics, .instrumental-canvas") && canvas?.offsetWidth && details?.offsetWidth) {
        const { clientWidth, clientHeight } = page;
        const { offsetWidth, offsetLeft, offsetTop } = details;
        const edge = page.classList.contains("artwork-right") ? clientWidth - offsetLeft - offsetWidth : offsetLeft;
        const centred = page.classList.contains("instrumental-canvas");
        available = centred ? Math.min(offsetWidth, clientWidth * 0.9) : offsetWidth;
        // Leave room for a separate song column on wide Canvas views.
        if (!centred && available >= 560) available = Math.round(available * 0.56);
        size = Math.min(available / 5, clientWidth * 0.06, clientHeight * 0.09, 92);
        const bottom = clientHeight - offsetTop + (centred ? size * 0.42 : -details.offsetHeight);
        if (centred) clock.dataset.centred = "";
        clock.style.setProperty("--clock-edge", (centred ? clientWidth / 2 : edge) + "px");
        clock.style.setProperty("--clock-bottom", bottom + "px");
        clock.dataset.dock = "canvas";
      } else {
        const bottom = album.offsetTop + album.offsetHeight;
        const room = page.clientHeight - bottom;
        // The clock stands about two and a half digits tall, plus a gap on each side.
        size = Math.min(albumWidth / 6, room / 3.4, 76);
        if (size < 26) return fitCities();
        available = albumWidth;
        clock.style.setProperty("--clock-edge", album.offsetLeft + "px");
        clock.style.setProperty("--clock-width", albumWidth + "px");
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
        const width = clock.querySelector<HTMLElement>(".new-year-time")?.offsetWidth;
        if (width) available = Math.min(available, width);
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
