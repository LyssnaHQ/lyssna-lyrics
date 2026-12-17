import { useEffect, useRef, type RefObject } from "react";
import { VISUALISER_BARS, VISUALISER_BAR_FILL, type VisualiserFrame } from "./visualiser-frame";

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
  const source = useRef(spectrum);
  source.current = spectrum;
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
    const surface = { canvas: element, heights: new Float32Array(VISUALISER_BARS), rise: new Float32Array(VISUALISER_BARS) };
    motion.current = surface;
    let sampled = -Infinity;
    function poll() {
      const sample = live.current ? source.current() : undefined;
      for (let index = 0; index < targets.length; index++) {
        const level = (sample?.[index] ?? 0) / 255;
        peaks[index] = Math.max(level, peaks[index] * 0.997, 0.5);
        // Match Lyssna's contrast and leave headroom for a loud chorus.
        targets[index] = 0.9 * Math.max(0, (level / peaks[index] - 0.3) / 0.7) ** 1.6;
      }
    }
    let colour = "";
    let checked = 0;
    let lit = false;
    let drawnAt = 0;
    let cssWidth = 0;
    let cssHeight = 0;
    let frame = 0;
    const page = element.ownerDocument;
    const release = () => {
      view.cancelAnimationFrame(frame);
      frame = drawnAt = 0;
      sampled = -Infinity;
      lit = false;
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
    page.addEventListener("visibilitychange", wake);
    // Reading clientWidth during animation forces pending lyric styles to flush.
    const observer = new ResizeObserver(([entry]) => {
      cssWidth = entry.contentRect.width;
      cssHeight = entry.contentRect.height;
      wake();
    });
    observer.observe(element);
    const radii = [0, 0, 0, 0];
    const draw = (time: number) => {
      if (!live.current && !lit) return release();
      frame = view.requestAnimationFrame(draw);
      if (time - sampled >= 32) { sampled = time; poll(); }
      if (!lit && !targets.some((target) => target > 0)) return;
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
      if (!colour || time - checked > 500) {
        colour = view.getComputedStyle(element).color;
        checked = time;
      }
      context.clearRect(0, 0, width, height);
      context.fillStyle = colour;
      const slot = width / shown.length;
      const bar = Math.max(1, slot * VISUALISER_BAR_FILL);
      const seconds = drawnAt && !resized ? Math.max(0.004, (time - drawnAt) / 1000) : 0;
      drawnAt = time;
      context.beginPath();
      lit = false;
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
        lit ||= tall > 0;
        if (tall < 1) continue;
        const wide = Math.round(bar);
        const round = Math.min(wide * 0.3, 4 * ratio, tall / 2);
        radii[0] = radii[1] = round;
        context.roundRect(
          Math.round(index * slot + (slot - bar) / 2),
          height - tall,
          wide,
          tall,
          radii,
        );
      }
      context.fill();
    };
    return () => {
      observer.disconnect();
      resume.current = undefined;
      page.removeEventListener("visibilitychange", wake);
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
