import { useEffect, useMemo, useRef } from "react";
import type { SpotifyCapture } from "./creator/spotify-capture";
import type { Host } from "./host";
import type { Settings } from "./settings";
import { cappedFps } from "./lyssna/frame-cap";
import type { Lyrics } from "./lyssna/types";
import { preceding } from "./playback";

function snowflakePath() {
  const path = new Path2D();
  for (let arm = 0; arm < 6; arm++) {
    const angle = arm * Math.PI / 3;
    const x = Math.sin(angle);
    const y = -Math.cos(angle);
    path.moveTo(0, 0);
    path.lineTo(x * 0.45, y * 0.45);
    path.moveTo(x * 0.35 + y * 0.1, y * 0.35 - x * 0.1);
    path.lineTo(x * 0.25, y * 0.25);
    path.lineTo(x * 0.35 - y * 0.1, y * 0.35 + x * 0.1);
  }
  return path;
}

export function LyricsSnowfall({ host, trackId, capture, playing, settings, lyrics, read = host.position }: {
  settings: Settings;
  host: Host;
  trackId: string;
  capture: SpotifyCapture;
  playing: boolean;
  lyrics?: Lyrics;
  read?: () => number;
}) {
  const surface = useRef<HTMLCanvasElement>(null);
  const cues = useMemo(() => lyrics?.synced ? lyrics.lines
    .filter(line => !line.background && Number.isFinite(line.start_ms) && line.end_ms > line.start_ms)
    .map(line => ({ start: line.start_ms / 1000 })).sort((a, b) => a.start - b.start) : [], [lyrics]);
  const playback = useRef({ read, playing, cues, settings });
  playback.current = { read, playing, cues, settings };
  const redraw = useRef<() => void>(undefined);
  useEffect(() => {
    redraw.current?.();
  }, [settings.lyrics_snow_density, settings.lyrics_snow_size, settings.lyrics_snow_music, settings.reduce_motion]);

  useEffect(() => {
    const canvas = surface.current;
    const page = canvas?.ownerDocument;
    const view = page?.defaultView;
    const context = canvas?.getContext("2d");
    if (!canvas || !page || !view || !context) return;
    const reduced = view.matchMedia("(prefers-reduced-motion: reduce)");
    const shape = snowflakePath();
    const flakes = Array.from({ length: 144 }, () => {
      const depth = Math.random();
      return {
        x: Math.random(), y: Math.random(), phase: Math.random() * Math.PI * 2,
        size: 6 + depth * depth * 8, speed: 14 + depth * 30,
        sway: 7 + depth * 20, opacity: 0.18 + depth * 0.38,
        spin: (0.35 + Math.random() * 0.7) * (Math.random() < 0.5 ? -1 : 1),
      };
    });
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = -Infinity;
    let driftTime = 0;
    let fallTime = 0;
    let wind = 0;
    let pulse = 0;
    let requested = false;
    let active = true;
    let analysis: Awaited<ReturnType<Host["analysis"]>>;

    function pulseAt(second: number) {
      const beats = analysis?.beats;
      if (beats?.length) {
        const beat = preceding(beats, second);
        return beat ? Math.max(0, 1 - (second - beat.start) / 0.25) ** 2 : 0;
      }
      const captured = capture.spectrum(trackId);
      if (captured?.length) {
        const bands = Math.min(8, captured.length);
        let bass = 0;
        for (let index = 0; index < bands; index++) bass += captured[index];
        return bass / (bands * 255);
      }
      const cue = preceding(playback.current.cues, second);
      return cue ? Math.max(0, 1 - (second - cue.start) / 0.3) ** 2 * 0.65 : 0;
    }

    const draw = (elapsed: number) => {
      driftTime += elapsed;
      // Render near display resolution while bounding the animated canvas on large windows.
      const scale = Math.min(view.devicePixelRatio || 1, 2, Math.sqrt(4_194_304 / (width * height)), 4096 / Math.max(width, height));
      const pixelWidth = Math.max(1, Math.round(width * scale));
      const pixelHeight = Math.max(1, Math.round(height * scale));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.clearRect(0, 0, canvas.width, canvas.height);
      const { playing, read: readPosition, settings } = playback.current;
      const position = playing && settings.lyrics_snow_music && !settings.reduce_motion && !reduced.matches ? readPosition() : -1;
      const target = Number.isFinite(position) && position >= 0 ? pulseAt(position / 1000) : 0;
      const response = target > pulse ? 0.18 : 0.42;
      pulse = elapsed && settings.lyrics_snow_music ? pulse + (target - pulse) * (1 - Math.exp(-elapsed / response)) : 0;
      fallTime += elapsed * settings.lyrics_snow_speed / 100 * (1 + pulse * 0.9);
      wind += elapsed * settings.lyrics_snow_wind * (1 + pulse * 0.5);
      const travel = height + 40;
      const base = Math.max(22, Math.min(72, width * height / 19_000));
      const count = Math.min(flakes.length, Math.round(base * settings.lyrics_snow_density / 100));
      context.strokeStyle = "#e9f5ff";
      context.lineCap = "round";
      context.lineJoin = "round";
      for (let index = 0; index < count; index++) {
        const flake = flakes[index];
        const y = (flake.y * travel + fallTime * flake.speed) % travel - 20;
        const sway = Math.sin(driftTime * 0.6 + flake.phase) * flake.sway * (1 + pulse * 0.5);
        const span = width + 40;
        const drift = flake.x * span + wind * flake.speed / 36 + sway;
        const x = ((drift % span) + span) % span - 20;
        const size = flake.size * settings.lyrics_snow_size / 100 * (1 + pulse * 0.12);
        const pixelSize = size * scale;
        const angle = flake.phase + driftTime * flake.spin;
        const cos = Math.cos(angle) * pixelSize;
        const sin = Math.sin(angle) * pixelSize;
        context.setTransform(cos, sin, -sin, cos, x * scale, y * scale);
        context.lineWidth = Math.max(0.072, 0.85 / pixelSize);
        context.globalAlpha = flake.opacity * (0.78 + pulse * 0.22);
        context.stroke(shape);
      }
      context.resetTransform();
    };

    const tick = (now: number) => {
      frame = 0;
      if (page.hidden || !width || !height) return;
      if (reduced.matches || playback.current.settings.reduce_motion) {
        draw(0);
        return;
      }
      if (now - last >= 1000 / cappedFps(30) - 1) {
        const elapsed = Number.isFinite(last) ? Math.min((now - last) / 1000, 0.1) : 0;
        last = now;
        draw(elapsed);
      }
      frame = view.requestAnimationFrame(tick);
    };

    const update = () => {
      if (page.hidden) {
        view.cancelAnimationFrame(frame);
        frame = 0;
        return;
      }
      if (!requested && !reduced.matches && !playback.current.settings.reduce_motion && playback.current.settings.lyrics_snow_music) {
        requested = true;
        void host.analysis(trackId)?.then(result => {
          if (!active) return;
          analysis = result;
          update();
        });
      }
      last = -Infinity;
      if (!frame) frame = view.requestAnimationFrame(tick);
    };

    redraw.current = update;
    const observer = new ResizeObserver(([entry]) => {
      ({ width, height } = entry.contentRect);
      update();
    });
    observer.observe(canvas);
    view.addEventListener("resize", update);
    page.addEventListener("visibilitychange", update);
    reduced.addEventListener("change", update);
    return () => {
      active = false;
      redraw.current = undefined;
      view.cancelAnimationFrame(frame);
      observer.disconnect();
      view.removeEventListener("resize", update);
      page.removeEventListener("visibilitychange", update);
      reduced.removeEventListener("change", update);
    };
  }, [host, trackId, capture]);

  return <canvas ref={surface} className="lyrics-snowfall" aria-hidden="true" />;
}
