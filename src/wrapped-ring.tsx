import { clamp01 } from "./unit-interval";
import { useLatest } from "./component-refs";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Host } from "./host";
import { cappedFps } from "./lyssna/frame-cap";
import { preceding } from "./timeline";
import type { WrappedAudioMeter } from "./wrapped-audio-levels";

const bands = 24;
const genreBands = [2, 5, 8, 12, 17];
export function WrappedRing({ host, trackId, playing, color, reduceMotion, genreBars, meter, place }: {
  host: Host; trackId?: string; playing: boolean; color: string; reduceMotion: boolean;
  genreBars: RefObject<HTMLSpanElement | null>;
  meter?: WrappedAudioMeter;
  place?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useLatest(playing);
  const [track, setTrack] = useState<{ id: string; analysis: Awaited<ReturnType<Host["analysis"]>> }>();
  useEffect(() => {
    if (!trackId || reduceMotion) return;
    let live = true;
    void host.analysis(trackId)?.then(analysis => { if (live) setTrack({ id: trackId, analysis }); });
    return () => { live = false; };
  }, [host, trackId, reduceMotion]);
  const segments = track?.id === trackId ? track?.analysis?.segments : undefined;

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const levels = new Float32Array(bands);
    const media = new Float32Array(bands);
    let width = element.clientWidth;
    let turn = 0, last = 0, frame = 0;
    function draw(now: number) {
      frame = 0;
      if (!width) return;
      if (last && now - last < 1000 / cappedFps(45) - 1) {
        frame = requestAnimationFrame(draw);
        return;
      }
      const size = Math.round(width * Math.min(1.5, window.devicePixelRatio || 1));
      if (size !== element!.width || size !== element!.height) element!.width = element!.height = size;
      const segment = live.current && segments ? preceding(segments, host.position() / 1000) : undefined;
      const volume = segment ? clamp01((segment.loudness_max + 32) / 32) : 0;
      const mediaPlaying = !reduceMotion && meter?.current?.(media);
      const centre = size / 2;
      const radius = size * .3;
      const ink = context!;
      turn += last ? Math.min(now - last, 50) * .00008 : 0;
      last = now;
      ink.clearRect(0, 0, size, size);
      ink.strokeStyle = color;
      ink.lineCap = "round";
      ink.globalAlpha = .6;
      const strokeWidth = Math.max(2, size * .012);
      ink.lineWidth = strokeWidth;
      ink.beginPath();
      ink.arc(centre, centre, radius, 0, 2 * Math.PI);
      ink.stroke();
      for (let i = 0; i < bands; i++) {
        const pitch = segment?.pitches?.[Math.round(i * 11 / (bands - 1))] ?? 0;
        const target = mediaPlaying ? media[bands - 1 - i] : Number.isFinite(pitch) ? pitch * volume : 0;
        levels[i] += (target - levels[i]) * (target > levels[i] ? .5 : .14);
      }
      if (genreBars.current) {
        genreBands.forEach((band, index) => {
          const bar = genreBars.current?.children[index] as HTMLElement | undefined;
          bar?.style.setProperty("--level", Math.min(1, levels[band] * 1.4).toFixed(2));
        });
      }
      // The rounded bar caps meet the outside of the ring without painting over it.
      const barStart = radius + strokeWidth;
      for (let bar = 0; bar < bands * 2; bar++) {
        const index = bar < bands ? bar : bands * 2 - bar - 1;
        const level = levels[index];
        const angle = turn + bar * Math.PI / bands;
        const length = size * (.005 + level * .15);
        const x = Math.cos(angle), y = Math.sin(angle);
        ink.globalAlpha = .35 + level * .55;
        ink.beginPath();
        ink.moveTo(centre + x * barStart, centre + y * barStart);
        ink.lineTo(centre + x * (barStart + length), centre + y * (barStart + length));
        ink.stroke();
      }
      if (!reduceMotion) frame = requestAnimationFrame(draw);
    }
    draw(performance.now());
    const observer = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width;
      if (!frame && width > 0) {
        last = 0;
        draw(performance.now());
      }
    });
    observer.observe(element);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [host, segments, color, reduceMotion, genreBars, meter]);

  return <canvas ref={canvas} className="wrapped-ring" data-place={place || undefined} aria-hidden="true" />;
}
