import { useEffect, useRef, useState } from "react";
import { cappedFps } from "./lyssna/frame-cap";
import { localGimmickTime, type SongGimmicks } from "./lyssna-gimmicks";
import { LyricsSnowfall } from "./lyrics-snowfall";

function activeAt(effect: SongGimmicks[keyof SongGimmicks], now: number) {
  return !!effect?.fits && localGimmickTime(effect.starts) <= now && now < localGimmickTime(effect.ends);
}

export function SeasonalEffects({ gimmicks, view, reduceMotion, ...snow }:
  Pick<Parameters<typeof LyricsSnowfall>[0], "host" | "trackId" | "capture" | "playing" | "lyrics" | "read"> & {
    gimmicks: SongGimmicks; view: Window; reduceMotion: boolean;
  }) {
  const [now, setNow] = useState(Date.now);
  const newYear = gimmicks.new_year;
  const midnight = newYear?.countdown_to ? localGimmickTime(newYear.countdown_to) : NaN;
  useEffect(() => {
    let timer = 0;
    function update() {
      view.clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      if (view.document.hidden) return;
      let delay = activeAt(newYear, time) && time < midnight ? 1000 - time % 1000 : 60_000;
      for (const effect of [gimmicks.winter, newYear]) {
        if (!effect?.fits) continue;
        for (const edge of [effect.starts, effect.ends, effect.countdown_to]) {
          if (!edge) continue;
          const remaining = localGimmickTime(edge) - time;
          if (remaining > 0) delay = Math.min(delay, remaining);
        }
      }
      timer = view.setTimeout(update, delay);
    }
    update();
    view.document.addEventListener("visibilitychange", update);
    return () => {
      view.clearTimeout(timer);
      view.document.removeEventListener("visibilitychange", update);
    };
  }, [gimmicks, view, newYear, midnight]);

  if (activeAt(newYear, now) && Number.isFinite(midnight)) {
    if (now >= midnight) return reduceMotion ? null : <NewYearFireworks />;
    const seconds = Math.ceil((midnight - now) / 1000);
    const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(part => String(part).padStart(2, "0")).join(":");
    return <div className="lyrics-new-year-countdown" role="timer" aria-label="Countdown to New Year">
      <span>New Year</span> <span>{clock}</span>
    </div>;
  }
  return !reduceMotion && activeAt(gimmicks.winter, now) ? <LyricsSnowfall key={snow.trackId} {...snow} /> : null;
}

function NewYearFireworks() {
  const surface = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = surface.current;
    const page = canvas?.ownerDocument;
    const view = page?.defaultView;
    const context = canvas?.getContext("2d");
    if (!canvas || !page || !view || !context) return;
    const reduced = view.matchMedia("(prefers-reduced-motion: reduce)");
    const colours = ["#ffcf72", "#a7ceff", "#f9aee6", "#9ce6c7"];
    const particles = Array.from({ length: 38 }, (_, index) => {
      const angle = 2 * Math.PI * index / 38;
      const speed = 42 + Math.random() * 84;
      return { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed };
    });
    let frame = 0;
    let next = 0;
    let last = -Infinity;
    let started = 0;
    let burst = 0;
    let width = 0;
    let height = 0;
    const draw = (time: number) => {
      if (page.hidden || reduced.matches) return;
      const age = (time - started) / 1000;
      if (age >= 1.75) {
        context.clearRect(0, 0, width, height);
        next = view.setTimeout(launch, 700);
        return;
      }
      frame = view.requestAnimationFrame(draw);
      if (time - last < 1000 / cappedFps(30) - 1) return;
      last = time;
      context.clearRect(0, 0, width, height);
      const horizontal = burst % 2 ? 0.26 : 0.73;
      const vertical = 0.25 + 0.12 * (burst % 3);
      context.strokeStyle = colours[burst % colours.length];
      context.lineWidth = 1.5;
      context.lineCap = "round";
      context.globalAlpha = Math.sin(Math.PI * age / 1.75) * 0.65;
      const distance = 1 - Math.exp(-age * 1.7);
      context.beginPath();
      for (const particle of particles) {
        const x = width * horizontal + particle.x * distance;
        const y = height * vertical + particle.y * distance + age * age * 12;
        context.moveTo(x - particle.x * 0.034, y - particle.y * 0.034 - age * 2);
        context.lineTo(x, y);
      }
      context.stroke();
    };
    const launch = () => {
      if (page.hidden || reduced.matches || !width || !height) return;
      burst++;
      last = -Infinity;
      frame = view.requestAnimationFrame(time => { started = time; draw(time); });
    };
    const restart = () => {
      view.cancelAnimationFrame(frame);
      view.clearTimeout(next);
      context.clearRect(0, 0, width, height);
      launch();
    };
    const size = new ResizeObserver(([entry]) => {
      const box = entry.contentRect;
      const scale = Math.min(1, 1280 / Math.max(1, box.width, box.height));
      canvas.width = width = Math.round(box.width * scale);
      canvas.height = height = Math.round(box.height * scale);
      restart();
    });
    size.observe(canvas);
    page.addEventListener("visibilitychange", restart);
    reduced.addEventListener("change", restart);
    return () => {
      size.disconnect();
      page.removeEventListener("visibilitychange", restart);
      reduced.removeEventListener("change", restart);
      view.cancelAnimationFrame(frame);
      view.clearTimeout(next);
    };
  }, []);
  return <canvas ref={surface} className="lyrics-new-year-fireworks" aria-hidden="true" />;
}
