import { gridStep, type Beat } from "./beat-tempo";
import { formatTime } from "./ttml-creator-model";

export const RULER = 30;

export function rulerStep(zoom: number) {
  return (
    [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000, 30000].find(
      (ms) => (ms / 1000) * zoom >= 90,
    ) ?? 60000
  );
}

export function createTimeRuler(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  zoom: number, width: number, duration: number) {
  const step = rulerStep(zoom);
  const minor = step / 5;
  // Keep at most a viewport of labels as successive frames pan across a track.
  const slots = Math.ceil(width / (step / 1000 * zoom)) + 2;
  const labels: { ms: number; text: string }[] = [];
  context.font = "10px system-ui, sans-serif";
  context.textBaseline = "top";
  return (left: number) => {
    context.clearRect(0, 0, width, RULER);
    const from = Math.max(0, Math.floor(((left / zoom) * 1000) / minor) * minor);
    const to = Math.min(duration, ((left + width) / zoom) * 1000);
    let drawingMinor = false;
    for (let ms = from; ms <= to; ms += minor) {
      const x = Math.round((ms / 1000) * zoom - left) + 0.5;
      if (ms % step) {
        if (!drawingMinor) context.fillStyle = "#ffffff40";
        drawingMinor = true;
        context.fillRect(x, RULER - 5, 1, 5);
        continue;
      }
      drawingMinor = false;
      context.fillStyle = "#ffffff8c";
      context.fillRect(x, RULER - 12, 1, 12);
      context.fillStyle = "#ffffffb3";
      const slot = (ms / step) % slots;
      if (labels[slot]?.ms !== ms) labels[slot] = { ms, text: formatTime(ms) };
      context.fillText(labels[slot].text, x + 3, 8);
    }
  };
}

export function createBeatGrid(context: CanvasRenderingContext2D, zoom: number, width: number,
  duration: number, height: number, beat: Beat, divide: number, offset: number) {
  const step = gridStep(beat, divide);
  const anchor = beat.offsetMs + offset;
  const bar = divide * 4;
  const stride = step * zoom / 1000 >= 10 ? 1 : step * divide * zoom / 1000 >= 10 ? divide : bar;
  return (left: number) => {
    context.clearRect(0, 0, width, height);
    const first = Math.max(0, left * 1000 / zoom);
    const end = Math.min(duration, (left + width) * 1000 / zoom);
    let previous: string | undefined;
    for (let index = Math.ceil((first - anchor) / (step * stride)) * stride; anchor + index * step <= end; index += stride) {
      const x = Math.round((anchor + index * step) * zoom / 1000 - left);
      const color = index % bar === 0 ? "#ffe4a780" : index % divide === 0 ? "#ffe4a74a" : "#ffe4a725";
      if (previous !== color) {
        context.fillStyle = color;
        previous = color;
      }
      context.fillRect(x, 0, 1, height);
    }
  };
}
