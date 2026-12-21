import { useEffect, useRef, useState } from "react";
import { useCountdownPlacement } from "./countdown-placement";
import { NewYearFireworks } from "./new-year-fireworks";
import { localGimmickTime, type SongGimmicks } from "./lyssna-gimmicks";
import { LyricsSnowfall } from "./lyrics-snowfall";
import { useNewYear } from "./new-year";

const hour = 3_600_000;

// UTC+14 reaches New Year first. Also celebrate local midnight in fractional-offset zones.
function celebration(now: number, midnight: number, first: number) {
  const elapsed = now - first;
  const hourly = elapsed >= 0 && elapsed % hour < 10_000 && elapsed < 26 * hour + 10_000;
  const local = now >= midnight && now < midnight + 30_000;
  const nextHour = first + Math.max(0, Math.floor(elapsed / hour) + 1) * hour;
  const next = Math.min(
    now < midnight ? midnight : local ? midnight + 30_000 : Infinity,
    hourly ? now + 10_000 - elapsed % hour : nextHour <= first + 26 * hour ? nextHour : Infinity,
  );
  return { local, hourly, next };
}

export function SeasonalEffects({ winter, countdown, fireworks, view, reduceMotion, ...snow }:
  Pick<Parameters<typeof LyricsSnowfall>[0], "host" | "trackId" | "capture" | "playing" | "lyrics" | "read"> & {
    winter?: SongGimmicks["winter"]; countdown: boolean; fireworks: boolean; view: Window; reduceMotion: boolean;
  }) {
  const { midnight, previewing } = useNewYear(view, countdown || fireworks);
  const first = previewing ? midnight - 24 * hour : Date.UTC(new Date(midnight).getFullYear(), 0, 1) - 14 * hour;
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
      if (midnight) {
        delay = celebration(time, midnight, first).next - time;
        if (countdown && time >= midnight && time < midnight + 7000) delay = midnight + 7000 - time;
        if (countdown && time < midnight) delay = Math.min(delay, (midnight - time) % 1000 || 1000);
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
  }, [start, end, view, midnight, first, countdown]);

  const spotlight = now >= midnight - 10_000 && now < midnight + 7000;
  const showClock = countdown && !!midnight && now < midnight + 30_000;
  const clockRef = useCountdownPlacement(showClock && !spotlight, snow.trackId);
  if (!midnight) return !reduceMotion && start <= now && now < end
    ? <LyricsSnowfall key={snow.trackId} {...snow} /> : null;

  const { local: celebrating, hourly } = celebration(now, midnight, first);
  const seconds = Math.max(0, Math.ceil((midnight - now) / 1000));
  const year = previewing ? new Date(midnight - 1).getFullYear() + 1 : new Date(midnight).getFullYear();
  const showEnd = celebrating ? midnight + 30_000 : now - (now - first) % hour + 10_000;
  const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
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
          <span>{celebrating ? "Happy New Year!" : `New Year ${year}`}</span>
          <strong key={spotlight ? seconds : "clock"}>{celebrating ? year : spotlight ? seconds :
            Array.from(clock, (digit, index) => <span key={index}>{digit}</span>)}</strong>
        </div>
      </div>}
    {fireworks && !reduceMotion && (hourly || celebrating) && <NewYearFireworks finale={celebrating} ends={showEnd} />}
  </>;
}
