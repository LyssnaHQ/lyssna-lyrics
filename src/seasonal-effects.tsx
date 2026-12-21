import { useEffect, useMemo, useState } from "react";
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
  const next = schedule.find(city => city.time > now);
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
  const clock = clockText(seconds);
  const city = next ?? current;
  const cityTime = local && next ? clockText(Math.ceil((next.time - now) / 1000)) : "";
  const progress = celebrating ? 1 : spotlight ? seconds / 10 : (seconds % 60 || 60) / 60;
  return <>
    {showClock &&
      <div ref={clockRef} className="lyrics-new-year-countdown" role="timer" data-spotlight={spotlight || undefined}
        data-motion={!reduceMotion || undefined} data-midnight={celebrating || undefined}>
        <svg className="new-year-dial" viewBox="-60 -60 120 120" aria-hidden="true">
          <circle r="57" fill="none" stroke="currentColor" strokeWidth=".4" opacity=".5" />
          <circle r="52" fill="none" stroke="currentColor" strokeWidth="4" pathLength="60" strokeDasharray=".16 .84" />
          <circle r="46" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"
            pathLength="100" strokeDasharray="100" strokeDashoffset={100 * (1 - progress)} transform="rotate(-90)" />
          <path d="M0 -59 L3 -54 L0 -49 L-3 -54 Z" fill="white" />
          {!spotlight && <path d="M0 -33 Q3 -3 28 0 Q3 3 0 33 Q-3 3 -28 0 Q-3 -3 0 -33" fill="currentColor" />}
        </svg>
        <div className="new-year-face">
          <span>{celebrating ? "Happy New Year!" : local ? `New Year ${year}` : "World countdown"}</span>
          <strong key={spotlight ? seconds : "clock"}>{celebrating ? year : spotlight ? seconds :
            Array.from(clock, (digit, index) => <span key={index}>{digit}</span>)}</strong>
        </div>
        {!spotlight && city && <div className="new-year-cities">
          <span>{next ? "Up next" : "Now celebrating"}</span>
          {city.places.map(({ name, Flag }) => <span key={name}>
            {Flag && <Flag aria-hidden="true" />}{name}
          </span>)}
          {cityTime && <time>{cityTime}</time>}
        </div>}
      </div>}
    {fireworks && !reduceMotion && showEnd > now && <NewYearFireworks finale={localShow} ends={showEnd} />}
  </>;
}
