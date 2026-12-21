import { MicVocal } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCountdownPlacement } from "./countdown-placement";
import { NewYearFireworks } from "./new-year-fireworks";
import { localGimmickTime, type SongGimmicks } from "./lyssna-gimmicks";
import { LyricsSnowfall } from "./lyrics-snowfall";
import { useNewYear } from "./new-year";
import { worldMidnights } from "./world-midnights";

function clockText(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
}

const hour = 3_600_000;
const ringWidths = { hour: 4.5, minute: 5.4, city: 6.6, finale: 1.5 };

function CountdownRing({ kind, end, now, duration, motion }: {
  kind: keyof typeof ringWidths; end: number; now: number; duration: number; motion: boolean;
}) {
  const ring = useRef<HTMLDivElement>(null);
  const strokeWidth = ringWidths[kind];
  useLayoutEffect(() => {
    const element = ring.current;
    const page = element?.ownerDocument;
    if (!element || !page?.defaultView || !motion) return;
    const reduced = page.defaultView.matchMedia("(prefers-reduced-motion: reduce)");
    const halves = element.querySelectorAll(".new-year-sweep svg");
    const sweeps: Animation[] = [];
    const cancel = () => sweeps.splice(0).forEach(sweep => sweep.cancel());
    const sync = () => {
      cancel();
      if (page.hidden || reduced.matches) return;
      // Rotate a static arc inside each clip. Only the transform changes
      // between ticks, and the right half waits for the left to empty.
      const left = end - Date.now();
      const elapsed = duration - left;
      if (kind !== "finale" && left > 0) {
        // Fade only at the edges. The ring occupies the same space throughout.
        const edge = Math.min(380 / left, 0.5);
        sweeps.push(element.animate([
          { opacity: 0, transform: "scale(.86)" },
          { opacity: 1, transform: "scale(1)", offset: edge },
          { opacity: 1, transform: "scale(1)", offset: 1 - edge },
          { opacity: 0, transform: "scale(.86)" },
        ], { duration: left, fill: "both" }));
      }
      halves.forEach((half, i) => {
        sweeps.push(half.animate(
          [{ transform: "rotate(0deg)" }, { transform: "rotate(-180deg)" }],
          { duration: duration / 2, delay: i * duration / 2 - elapsed, easing: "linear", fill: "both" },
        ));
      });
    };
    sync();
    page.addEventListener("visibilitychange", sync);
    reduced.addEventListener("change", sync);
    return () => {
      cancel();
      page.removeEventListener("visibilitychange", sync);
      reduced.removeEventListener("change", sync);
    };
  }, [end, duration, motion, kind]);
  const elapsed = 360 * Math.max(0, 1 - (end - now) / duration);
  return <div className="new-year-ring" data-ring={kind} ref={ring}>
    <svg viewBox="0 0 100 100" fill="none" strokeWidth={strokeWidth}>
      <circle cx="50" cy="50" r="46" stroke="currentColor" opacity=".19" />
    </svg>
    <div className="new-year-sweep">
      {[0, 1].map(side => <div key={side}>
        <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
          style={{ transform: `rotate(${-Math.min(180, Math.max(0, elapsed - side * 180))}deg)` }}>
          <path d={side ? "M50 4a46 46 0 0 1 0 92" : "M50 96a46 46 0 0 1 0 -92"} />
        </svg>
      </div>)}
    </div>
  </div>;
}

export function SeasonalEffects({ winter, countdown, fireworks, view, reduceMotion, ...snow }:
  Pick<Parameters<typeof LyricsSnowfall>[0], "host" | "trackId" | "capture" | "playing" | "lyrics" | "read"> & {
    winter?: SongGimmicks["winter"]; countdown: boolean; fireworks: boolean; view: Window; reduceMotion: boolean;
  }) {
  const { midnight, year, utc } = useNewYear(view, countdown || fireworks);
  const schedule = useMemo(() => worldMidnights(year, utc), [year, utc]);
  const last = schedule.at(-1)?.time ?? 0;
  const [now, setNow] = useState(Date.now);
  const start = winter?.fits ? localGimmickTime(winter.starts) : NaN;
  const end = winter?.fits ? localGimmickTime(winter.ends) : NaN;
  useEffect(() => {
    let timer = 0;
    function update() {
      view.clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      if (view.document.hidden) return;
      let delay = Infinity;
      if (midnight && time < last + 30_000) {
        if (countdown) delay = ((last - time) % 1000 + 1000) % 1000 || 1000;
        else {
          const next = schedule.find(city => city.time + 10_000 > time);
          if (next) delay = (next.time > time ? next.time : next.time + 10_000) - time;
          for (const edge of [midnight, midnight + 30_000]) {
            if (edge > time) delay = Math.min(delay, edge - time);
          }
        }
      }
      for (const edge of [start, end]) {
        if (edge > time) delay = Math.min(delay, edge - time);
      }
      if (Number.isFinite(delay)) timer = view.setTimeout(update, Math.min(delay, 60_000));
    }
    update();
    view.document.addEventListener("visibilitychange", update);
    return () => {
      view.clearTimeout(timer);
      view.document.removeEventListener("visibilitychange", update);
    };
  }, [start, end, view, midnight, schedule, last, countdown]);

  const spotlight = now >= midnight - 10_000 && now < midnight + 7000;
  const nextIndex = schedule.findIndex(city => city.time > now);
  const next = schedule[nextIndex];
  const current = schedule.find(city => city.time <= now && now < city.time + 10_000);
  const showClock = countdown && !!midnight && (!!next || !!current || spotlight);
  const clockRef = useCountdownPlacement(showClock && !spotlight, snow.trackId);
  if (!midnight) return !reduceMotion && start <= now && now < end
    ? <LyricsSnowfall key={snow.trackId} {...snow} /> : null;

  const localShow = now >= midnight && now < midnight + 30_000;
  const celebrating = now >= midnight && (spotlight || !next);
  const local = now < midnight;
  const target = local ? midnight : next?.time ?? now;
  const seconds = Math.max(0, Math.ceil((target - now) / 1000));
  const showEnd = localShow ? midnight + 30_000 : current ? current.time + 10_000 : 0;
  const digits = (text: string) => Array.from(text, (digit, index) =>
    <span key={index} className={digit === ":" ? "new-year-separator" : undefined}>{digit}</span>);
  const city = next ?? current;
  const cityTime = local && next ? clockText(Math.ceil((next.time - now) / 1000)) : "";
  // Keep the two clock rings on the listener's hour even after local midnight.
  const hourEnd = midnight + (Math.floor((now - midnight) / hour) + 1) * hour;
  const minuteEnd = now + ((hourEnd - now) % 60_000 || 60_000);
  const cityEnd = next && next.time < hourEnd ? next.time : undefined;
  const cityStart = Math.max(hourEnd - hour, schedule[nextIndex - 1]?.time ?? 0);
  return <>
    {showClock &&
      <div ref={clockRef} className="lyrics-new-year-countdown" role="timer" data-spotlight={spotlight || undefined}
        data-motion={!reduceMotion || undefined} data-midnight={celebrating || undefined}>
        <div className="new-year-dial" aria-hidden="true">
          {spotlight ? <CountdownRing kind="finale" end={midnight} now={celebrating ? midnight - 10_000 : now}
            duration={10_000} motion={!reduceMotion && !celebrating} /> : <>
            <CountdownRing kind="hour" end={hourEnd} now={now} duration={hour} motion={!reduceMotion} />
            <CountdownRing kind="minute" end={minuteEnd} now={now} duration={60_000} motion={!reduceMotion} />
            {cityEnd && <CountdownRing kind="city" end={cityEnd} now={now} duration={cityEnd - cityStart} motion={!reduceMotion} />}
            <MicVocal strokeWidth={1.8} />
          </>}
        </div>
        <div className="new-year-face">
          <span>{celebrating ? "Happy New Year!" : local ? `New Year ${year}` : "World countdown"}</span>
          <strong key={spotlight ? seconds : "clock"}>{celebrating ? year : spotlight ? seconds : digits(clockText(seconds))}</strong>
        </div>
        {!spotlight && city && <div className="new-year-cities">
          <span>{next ? "Up next" : "Now celebrating"}</span>
          {city.places.map(({ name, Flag }) => <span key={name}>
            {Flag && <Flag aria-hidden="true" />}{name}
          </span>)}
          {cityTime && <time data-off-hour={cityEnd ? true : undefined}>{digits(cityTime)}</time>}
        </div>}
      </div>}
    {fireworks && !reduceMotion && showEnd > now && <NewYearFireworks finale={localShow} ends={showEnd} />}
  </>;
}
