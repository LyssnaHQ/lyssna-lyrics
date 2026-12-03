import { useEffect, useRef, useState, type RefObject } from "react";
import type { Host } from "./host";
import { cappedFps } from "./lyssna/frame-cap";
import { preceding } from "./playback";
import { wrappedSpectrumBands as bands, wrappedSpectrumFrameMs } from "./wrapped-alignment";
import type { WrappedClipPlayback } from "./wrapped-playback";

const genreBands = [2, 5, 8, 12, 17];

export function WrappedRing({ host, trackId, clip, readPosition, playing, color, reduceMotion, genreBars }: {
  host: Host; trackId?: string; clip?: WrappedClipPlayback; readPosition: () => number; playing: () => boolean; color: string; reduceMotion: boolean;
  genreBars: RefObject<HTMLSpanElement | null>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ readPosition, playing, clip });
  live.current = { readPosition, playing, clip };
  const isClip = !!clip;
  const [track, setTrack] = useState<{ id: string; analysis: Awaited<ReturnType<Host["analysis"]>> }>();
  useEffect(() => {
    if (!trackId || isClip || reduceMotion) return;
    let live = true;
    void host.analysis(trackId)?.then(analysis => { if (live) setTrack({ id: trackId, analysis }); });
    return () => { live = false; };
  }, [host, trackId, isClip, reduceMotion]);
  const segments = track?.id === trackId ? track?.analysis?.segments : undefined;

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const levels = new Float32Array(bands);
    let turn = 0, last = 0, frame = 0;
    function draw(now: number) {
      if (last && now - last < 1000 / cappedFps(45) - 1) {
        frame = requestAnimationFrame(draw);
        return;
      }
      const width = element!.clientWidth;
      const size = Math.round(width * Math.min(1.5, window.devicePixelRatio || 1));
      if (size !== element!.width || size !== element!.height) element!.width = element!.height = size;
      const { clip, readPosition, playing } = live.current;
      const clipBands = playing() ? clip?.bars : undefined;
      const clipFrame = clip && clipBands?.length
        ? Math.min(clipBands.length / bands - 1, Math.floor(clip.audio.currentTime * 1000 / wrappedSpectrumFrameMs)) * bands
        : 0;
      const time = readPosition() / 1000;
      const segment = !clip && playing() && segments ? preceding(segments, time) : undefined;
      const volume = segment ? Math.max(0, Math.min(1, (segment.loudness_max + 32) / 32)) : 0;
      const centre = size / 2;
      const radius = size * .3;
      const ink = context!;
      turn += last ? Math.min(now - last, 50) * .00008 : 0;
      last = now;
      ink.clearRect(0, 0, size, size);
      ink.strokeStyle = color;
      ink.lineCap = "round";
      ink.globalAlpha = .6;
      ink.lineWidth = Math.max(2, size * .012);
      ink.beginPath();
      ink.arc(centre, centre, radius, 0, 2 * Math.PI);
      ink.stroke();
      for (let i = 0; i < bands; i++) {
        const pitch = segment?.pitches?.[Math.round(i * 11 / (bands - 1))] ?? 0;
        const target = clipBands ? (clipBands[clipFrame + i] ?? 0) / 255 : Number.isFinite(pitch) ? pitch * volume : 0;
        levels[i] += (target - levels[i]) * (target > levels[i] ? .5 : .14);
      }
      if (genreBars.current) {
        genreBands.forEach((band, index) => {
          const bar = genreBars.current?.children[index] as HTMLElement | undefined;
          bar?.style.setProperty("--level", Math.min(1, levels[band] * 1.4).toFixed(2));
        });
      }
      for (let bar = 0; bar < bands * 2; bar++) {
        const index = bar < bands ? bar : bands * 2 - bar - 1;
        const level = levels[index];
        const angle = turn + bar * Math.PI / bands;
        const length = size * (.005 + level * .15);
        const x = Math.cos(angle), y = Math.sin(angle);
        ink.globalAlpha = .35 + level * .55;
        ink.beginPath();
        ink.moveTo(centre + x * radius, centre + y * radius);
        ink.lineTo(centre + x * (radius + length), centre + y * (radius + length));
        ink.stroke();
      }
      if (!reduceMotion) frame = requestAnimationFrame(draw);
    }
    draw(performance.now());
    const observer = reduceMotion ? new ResizeObserver(() => { last = 0; draw(performance.now()); }) : undefined;
    observer?.observe(element);
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [segments, color, reduceMotion, genreBars]);

  return <canvas ref={canvas} className="wrapped-ring" aria-hidden="true" />;
}
