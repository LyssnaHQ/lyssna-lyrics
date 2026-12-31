import { createElement, type ReactElement, type SVGProps } from "react";
import flagSource from "../vendor/country-flag-icons-1.6.20/3x2.json?raw";
import citySource from "./world-cities.json?raw";
import { runtime } from "./seasonal-runtime";

type Flag = (props: SVGProps<SVGSVGElement>) => ReactElement;
export type Place = { name: string; Flag?: Flag };
type Shape = [string, Record<string, string | number>, ...Shape[]];
type CityGroup = [timeZone: string, country: string, ...names: string[]];
const hour = 3_600_000;

function shape([tag, attributes, ...children]: Shape, key: number): ReactElement {
  return createElement(tag, { ...attributes, key }, ...children.map(shape));
}

// Only the countdown uses these country-flag-icons v1.6.20 shapes. Keep
// one component per country so row placement can compare flag identities.
type Artwork = Record<string, [string, ...Shape[]]>;
let artwork: Artwork | undefined;
const flags = new Map<string, Flag>();
function countryFlag(country: string) {
  let Flag = flags.get(country);
  if (!Flag) {
    artwork ??= JSON.parse(flagSource) as Artwork;
    const [viewBox, ...nodes] = artwork[country];
    let shapes: ReactElement[] | undefined;
    Flag = props => createElement("svg",
      { xmlns: "http://www.w3.org/2000/svg", viewBox, ...props },
      shapes ??= nodes.map(shape));
    flags.set(country, Flag);
  }
  return Flag;
}

function cityMidnight(year: number, newYear: number, timeZone: string) {
  const minutes = runtime.winterOffset(newYear, timeZone);
  if (minutes !== undefined) return newYear - minutes * 60_000;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(newYear);
  const offset = parts.find(part => part.type === "timeZoneName")?.value;
  return offset ? Date.parse(year + "-01-01T00:00:00" + (offset.slice(3) || "Z")) : NaN;
}

// Resolve offsets once per year, including southern summer time. Both
// previews and detached lyrics windows use the same city groupings.
function cityOffsets(year: number) {
  const groups = new Map<number, Place[][]>();
  const cities = JSON.parse(citySource) as CityGroup[];
  const newYear = Date.UTC(year, 0, 1);
  for (const [timeZone, country, ...names] of cities) {
    try {
      const instant = cityMidnight(year, newYear, timeZone);
      if (!Number.isFinite(instant)) continue;
      const time = instant - newYear;
      const places = groups.get(time) ?? [];
      const Flag = countryFlag(country);
      places.push(names.map(name => ({ name, Flag })));
      groups.set(time, places);
    } catch {
      // Older Spotify runtimes may lack an individual IANA zone.
    }
  }
  // Preserve hourly celebrations even if the runtime lacks a zone.
  for (let offset = 14; offset >= -12; offset--) {
    const time = -offset * hour;
    if (!groups.has(time)) groups.set(time, [[{ name: "UTC" + (offset >= 0 ? "+" : "") + offset }]]);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([time, zones]) => {
    const longest = Math.max(...zones.map(zone => zone.length));
    const places = Array.from({ length: longest }, (_, i) => zones.flatMap(zone => zone[i] ?? [])).flat();
    return [time, places] as const;
  });
}

let schedule: { year: number; groups: ReturnType<typeof cityOffsets> } | undefined;
export function worldMidnights(year: number, utc: number) {
  if (!utc) return [];
  if (schedule?.year !== year) schedule = { year, groups: cityOffsets(year) };
  return schedule.groups.map(([offset, places]) => ({ time: utc + offset, places }));
}
