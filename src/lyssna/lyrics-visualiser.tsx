import { onVisibilityChange } from "../listen";
import { useLatest } from "../component-refs";
import { useEffect, useRef, type RefObject } from "react";
import { VISUALISER_BARS, VISUALISER_BAR_FILL, type VisualiserFrame } from "./visualiser-frame";

// Match Lyssna's contrast and leave headroom for a loud chorus.
const contrast = (level: number, peak: number) => 0.9 * Math.max(0, (level / peak - 0.3) / 0.7) ** 1.6;
let levels: Float32Array | undefined;

function sampleBars(sample: Uint8Array | undefined, targets: Float32Array, peaks: Float32Array) {
  // During silence, quiet passages and new peaks the contrast depends only
  // on the byte sample. Match the precision of the running peak buffer.
  if (!levels) {
    levels = new Float32Array(256);
    for (let i = 0; i < levels.length; i++) {
      const level = i / 255;
      levels[i] = contrast(level, Math.fround(Math.max(level, 0.5)));
    }
  }
  let active = false;
  for (let i = 0; i < targets.length; i++) {
    const byte = sample?.[i] ?? 0;
    const level = byte / 255;
    const peak = peaks[i] * 0.997;
    const base = Math.max(level, 0.5);
    peaks[i] = Math.max(base, peak);
    targets[i] = peak <= base ? levels[byte] : contrast(level, peaks[i]);
    active ||= targets[i] > 0;
  }
  return active;
}

/** Cover-tinted bars driven by measured audio or estimated song motion. */
export function LyricsVisualiser({
  playing,
  opacity,
  spectrum,
  motion,
}: {
  playing: boolean;
  opacity: number;
  spectrum: () => Uint8Array | undefined;
  motion: RefObject<VisualiserFrame | null>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useLatest(spectrum);
  const live = useRef(playing);
  const resume = useRef<() => void>(undefined);
  live.current = playing;
  useEffect(() => { if (playing) resume.current?.(); }, [playing]);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    const view = element?.ownerDocument.defaultView;
    if (!view || !element || !context) return;
    const targets = new Float32Array(VISUALISER_BARS);
    const shown = new Float32Array(VISUALISER_BARS);
    const peaks = new Float32Array(VISUALISER_BARS).fill(0.5);
    const surface = {
      canvas: element, heights: new Float32Array(VISUALISER_BARS), rise: new Float32Array(VISUALISER_BARS),
      left: new Float32Array(VISUALISER_BARS), barWidth: 0, peak: 0,
    };
    motion.current = surface;
    let sampled = -Infinity;
    let hasTargets = false;
    let colour = "";
    let checked = 0;
    let drawnAt = 0;
    let cssWidth = 0;
    let cssHeight = 0;
    let frame = 0;
    const page = element.ownerDocument;
    const release = () => {
      view.cancelAnimationFrame(frame);
      frame = drawnAt = 0;
      sampled = -Infinity;
      surface.peak = 0;
      hasTargets = false;
      shown.fill(0);
      targets.fill(0);
      surface.heights.fill(0);
      surface.rise.fill(0);
      if (element.width) element.width = element.height = 0;
    };
    const wake = () => {
      if (page.hidden || !cssWidth || !cssHeight) release();
      else if (!frame && live.current) frame = view.requestAnimationFrame(draw);
    };
    resume.current = wake;
    const stopVisibility = onVisibilityChange(wake, page);
    // Reading clientWidth during animation forces pending lyric styles to flush.
    const observer = new ResizeObserver(([entry]) => {
      cssWidth = entry.contentRect.width;
      cssHeight = entry.contentRect.height;
      wake();
    });
    observer.observe(element);
    const radii = [0, 0, 0, 0];
    const { left } = surface;
    const pixels = new Int32Array(VISUALISER_BARS);
    let previousRadius = 0;
    let previousWidth = 0;
    const draw = (time: number) => {
      if (!live.current && !surface.peak) return release();
      frame = view.requestAnimationFrame(draw);
      if (time - sampled >= 32) {
        sampled = time;
        hasTargets = sampleBars(live.current ? source.current() : undefined, targets, peaks);
      }
      if (!surface.peak && !hasTargets) return;
      // Only 48 rounded bars. Bound the backing store to about 2 MiB
      // per RGBA buffer even on large or high-DPI windows.
      const ratio = Math.min(2, view.devicePixelRatio || 1, Math.sqrt(524288 / (cssWidth * cssHeight)));
      const width = Math.round(cssWidth * ratio);
      const height = Math.round(cssHeight * ratio);
      if (!width || !height) return;
      const resized = element.width !== width || element.height !== height;
      if (resized) {
        element.width = width;
        element.height = height;
      }
      const lastColour = colour;
      if (!colour || time - checked > 500) {
        colour = view.getComputedStyle(element).color;
        checked = time;
      }
      if (width !== previousWidth) {
        previousWidth = width;
        const slot = width / shown.length;
        const bar = Math.max(1, slot * VISUALISER_BAR_FILL);
        surface.barWidth = Math.round(bar);
        for (let i = 0; i < left.length; i++) left[i] = Math.round(i * slot + (slot - bar) / 2);
      }
      const { barWidth } = surface;
      const radius = Math.min(barWidth * 0.3, 4 * ratio);
      const seconds = drawnAt && !resized ? Math.max(0.004, (time - drawnAt) / 1000) : 0;
      drawnAt = time;
      let changed = resized || colour !== lastColour || radius !== previousRadius;
      previousRadius = radius;
      let tallest = 0;
      // Express the attack and decay in seconds so a 165 Hz display
      // doesn't drain each beat between two samples.
      const dt = Math.min(0.1, seconds || 1 / 60);
      const attack = 1 - Math.exp(-dt / 0.024);
      const decay = 1 - Math.exp(-dt / 0.13);
      for (let index = 0; index < shown.length; index++) {
        const value = shown[index];
        const gap = targets[index] - value;
        shown[index] = value + gap * (gap > 0 ? attack : decay);
        const tall = Math.round(shown[index] * height);
        const fraction = tall / height;
        surface.rise[index] = seconds ? (fraction - surface.heights[index]) / seconds : 0;
        surface.heights[index] = fraction;
        tallest = Math.max(tallest, tall);
        changed ||= pixels[index] !== tall;
        pixels[index] = tall;
      }
      surface.peak = Math.fround(tallest / height);
      // Keep physics current even when pixel rounding hides the change.
      if (!changed) return;
      context.clearRect(0, 0, width, height);
      context.fillStyle = colour;
      context.beginPath();
      for (let index = 0; index < pixels.length; index++) {
        const tall = pixels[index];
        if (tall < 1) continue;
        radii[0] = radii[1] = Math.min(radius, tall / 2);
        context.roundRect(left[index], height - tall, barWidth, tall, radii);
      }
      context.fill();
    };
    return () => {
      observer.disconnect();
      resume.current = undefined;
      stopVisibility();
      release();
      if (motion.current === surface) motion.current = null;
    };
  }, [motion]);
  return (
    <canvas
      ref={canvas}
      className="lyrics-visualiser"
      aria-hidden="true"
      style={{ opacity: opacity / 100 }}
    />
  );
}
