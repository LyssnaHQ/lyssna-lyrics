import { useLayoutEffect, useRef, useState } from "react";
import type { Place } from "./world-midnights";

type Row = { places: Place[]; size: number };
type Measure = (text: string, size: number) => number;

const MOST = 5;
const GAP = 0.7;
const FLAG = 1.8;
const rotationMs = 5_000;

/** Keeps the cities' order, with those of one country sharing its flag. */
function byCountry(places: Place[]) {
  const groups: { Flag?: Place["Flag"]; names: string[] }[] = [];
  for (const { name, Flag } of places) {
    const group = Flag && groups.find(item => item.Flag === Flag);
    if (group) group.names.push(name);
    else groups.push({ Flag, names: [name] });
  }
  return groups;
}

/** The most cities that stay at least `least` tall in `width`, and the size
 *  that fills it with them. `measure` gives a text's width in ems, which
 *  shifts a little with its size in fonts with optical sizing. */
function fitCities(places: Place[], width: number, least: number, most: number, measure: Measure): Row {
  for (let count = Math.min(MOST, places.length); ; count--) {
    const shown = places.slice(0, count);
    const groups = byCountry(shown);
    let size = least;
    for (let pass = 0; pass < 3; pass++) {
      size = width / groups.reduce((sum, { Flag, names }) =>
        sum + (Flag ? FLAG : 0) + measure(names.join(", "), size), GAP * (groups.length - 1));
    }
    if (size >= least || count <= 1) return { places: shown, size: Math.min(size, most) };
  }
}

// Every city gets a turn. The last row borrows from the first to stay full.
function cityRows(places: Place[], width: number, least: number, most: number, measure: Measure) {
  const rows: Row[] = [];
  for (let start = 0; start < places.length; start += rows.at(-1)!.places.length) {
    rows.push(fitCities([...places.slice(start), ...places.slice(0, start)], width, least, most, measure));
  }
  return rows;
}

/** The next cities to reach midnight, a few at a time. Along the top of a
 *  Canvas they always fill their row; elsewhere they only shrink to fit. */
export function Cities({ places, elapsed }: { places: Place[]; elapsed: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<{ places: Place[]; rows: Row[] }>();
  useLayoutEffect(() => {
    const row = ref.current;
    const clock = row?.closest<HTMLElement>(".new-year-countdown");
    if (!row || !clock) return;
    // The lyrics can live in a popout with its own fonts.
    const page = row.ownerDocument;
    const ruler = page.createElement("canvas").getContext("2d");
    if (!ruler) return;
    function update() {
      if (!row || !clock || !ruler || !clock.clientWidth) return;
      const style = getComputedStyle(clock);
      const { fontWeight, fontFamily } = style;
      const measure = (text: string, size: number) => {
        ruler.font = `${fontWeight} ${size}px ${fontFamily}`;
        return ruler.measureText(text).width / size;
      };
      const text = parseFloat(style.fontSize);
      const digits = parseFloat(style.getPropertyValue("--clock-size")) || 34;
      const canvas = clock.dataset.dock === "canvas";
      const centred = canvas && !!clock.closest(".instrumental-canvas");
      let rows: Row[];
      if (canvas && !centred) {
        const compact = "compact" in clock.dataset;
        // Canvas measures text up to 0.7% narrower than the page draws it.
        rows = cityRows(places, row.clientWidth * 0.992,
          compact ? 11.5 : digits * 0.2, compact ? 26 : digits * 0.48, measure);
      } else {
        let width = clock.clientWidth * (centred ? 1 : 0.9);
        if (centred) clock.querySelectorAll<HTMLElement>(".new-year-label, .new-year-next > time")
          .forEach(node => { width -= node.offsetWidth + text; });
        rows = cityRows(places, width, text * 0.9, text, measure);
      }
      setFit(last => last?.places === places && last.rows.length === rows.length &&
        rows.every((next, i) => next.places.length === last.rows[i].places.length &&
          Math.abs(next.size - last.rows[i].size) < 0.05) ? last : { places, rows });
    }
    const resize = new ResizeObserver(update);
    resize.observe(clock);
    resize.observe(row);
    const docked = new MutationObserver(update);
    docked.observe(clock, { attributes: true, attributeFilter: ["data-dock", "data-compact", "style"] });
    page.fonts.addEventListener("loadingdone", update);
    update();
    return () => {
      resize.disconnect();
      docked.disconnect();
      page.fonts.removeEventListener("loadingdone", update);
    };
  }, [places]);
  const rows: { places: Place[]; size?: number }[] = fit?.places === places ? fit.rows : [{ places: places.slice(0, 2) }];
  const active = Math.floor(elapsed / rotationMs) % rows.length;
  return (
    <span ref={ref} className="new-year-cities">
      {rows.map((row, index) => (
        <span key={index} className="new-year-places" aria-hidden={index !== active} style={{ fontSize: row.size }}>
          {byCountry(row.places).map(({ Flag, names }) => (
            <span key={names[0]} className="new-year-place">
              {Flag && <Flag aria-hidden="true" />}
              <span>{names.join(", ")}</span>
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}
