import { listen } from "../listen";
import { fixed } from "./motion-format";
import { inkAt, type Piece } from "./highlighter-timing";
import { measure, pathAt, type Layout } from "./highlighter-layout";
import { highlighterAnchors, paint, setFloatingAnchors } from "./highlighter-paint";

/** Read every line before drawing any ink, including animation and resize
 *  frames. Interleaving those reads and writes forces a layout per line
 *  when the Highlighter is enabled midway through a song. */
type InkRead = () => () => void;
const queued = new Set<InkRead>();
let flushing = 0;
function batched(read: InkRead) {
  queued.add(read);
  if (flushing) return;
  flushing = requestAnimationFrame(() => {
    flushing = 0;
    const writes = [];
    for (const read of queued) writes.push(read());
    queued.clear();
    for (const write of writes) write();
  });
}

function cancelBatched(read: InkRead) {
  queued.delete(read);
  if (flushing && !queued.size) {
    cancelAnimationFrame(flushing);
    flushing = 0;
  }
}

// A new font can shift syllables without resizing the whole line. Share
// the resize observer and font listener across all markers in each window.
const inkObservers = new WeakMap<Document, {
  rows: Map<Element, () => void>;
  observer: ResizeObserver;
  stop: () => void;
}>();

function observeInk(element: HTMLElement, resize: () => void) {
  const page = element.ownerDocument;
  let shared = inkObservers.get(page);
  if (!shared) {
    const rows = new Map<Element, () => void>();
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) rows.get(entry.target)?.();
    });
    const stop = listen(page.fonts, "loadingdone", () => {
      for (const invalidate of rows.values()) invalidate();
    });
    shared = { rows, observer, stop };
    inkObservers.set(page, shared);
  }
  const { rows, observer, stop } = shared;
  rows.set(element, resize);
  observer.observe(element);
  return () => {
    rows.delete(element);
    if (rows.size) observer.unobserve(element);
    else {
      stop();
      observer.disconnect();
      inkObservers.delete(page);
    }
  };
}

function pieceFill(spans: HTMLElement[], pieces: Piece[]) {
  const fills = new Array<number | undefined>(spans.length);
  const layers = new Array<boolean>(spans.length);
  let ordered = true;
  for (let i = 0; i < spans.length; i++) {
    if (i && !(pieces[i].start_ms >= pieces[i - 1].start_ms)) ordered = false;
    layers[i] = spans[i].hasAttribute("data-sync-layer");
  }
  let previous = NaN;
  let first = 0;
  return (position: number) => {
    // Finished pieces stay complete until a seek. Later pieces can overlap.
    if (position === previous) return false;
    const forward = position > previous;
    if (!forward) first = 0;
    previous = position;
    for (let i = first; i < spans.length; i++) {
      const piece = pieces[i];
      // Initialize all spans once, then stop at the first untouched syllable.
      if (forward && ordered && position <= piece.start_ms) break;
      const value = inkAt(piece, position, piece.sungEnd ?? piece.end_ms);
      if (i === first && value === 1) first++;
      if (fills[i] === value) continue;
      // Only an early handoff needs a continuous fill alongside the marker.
      if (fills[i] === undefined || (fills[i] === 1) !== (value === 1))
        spans[i].toggleAttribute("data-ink-complete", value === 1);
      if (layers[i])
        spans[i].style.setProperty("--sync-ink", fixed(value * 100, 2) + "%");
      fills[i] = value;
    }
    return true;
  };
}

const styleChanges = { attributes: true, attributeFilter: ["style"] };

/** Drive a mounted line from the playback clock without rendering on each frame. */
export function attachInk(element: HTMLElement, sheet: HTMLElement, pieces: Piece[], seed: number) {
  const floating = element.closest<HTMLElement>(".gravity-word");
  let layout: Layout | undefined;
  let time = -Infinity;
  let path = 0, last = 0, drawn = false;
  const spans = [...element.querySelectorAll<HTMLElement>(".highlighter-piece")];
  const read = () => {
    const now = performance.now();
    const resized = !layout;
    const current = (layout ??= measure(element, spans, pieces, !!floating));
    if (time === -Infinity && floating) {
      return () => setFloatingAnchors(floating, current, seed);
    }
    const target = pathAt(current, pieces, time);
    const elapsed = last ? Math.min(100, now - last) : 1000 / 60;
    last = now;
    // A small easing window bridges consecutive words without delaying
    // held words. Seeking or replacing a layout still lands immediately.
    const finishing = time === Infinity;
    const jump = target - path;
    path = !drawn || resized || jump < -1 || jump > current.em * 9
      ? target
      : path + jump * (1 - Math.exp(-elapsed / (finishing ? 32 : 18)));
    drawn = true;
    const moving = Math.abs(target - path) > 0.3;
    if (!moving) {
      path = target;
      last = 0;
    }
    return () => {
      if (floating) setFloatingAnchors(floating, current, seed);
      paint(sheet, current, pieces, path, time, seed);
      if (moving) step();
    };
  };
  const step = () => batched(read);
  const stop = observeInk(element, () => {
    layout = undefined;
    if (floating || time !== -Infinity) step();
  });
  const transforms = new MutationObserver(records => {
    // Unchanged syllables keep their transforms until the next resize.
    const motions = layout?.motions;
    if (motions) for (const record of records) motions.delete(record.target);
    if (time !== -Infinity) step();
  });
  const fill = pieceFill(spans, pieces);
  for (const piece of spans) transforms.observe(piece, styleChanges);
  return {
    draw(position: number) {
      // A moving pen schedules its own next frame. Size and transform
      // changes invalidate it separately, even when playback is paused.
      if (!fill(position)) return;
      time = position;
      if (time !== -Infinity) return step();
      cancelBatched(read);
      if (floating) highlighterAnchors.delete(floating);
      if (sheet.hasChildNodes()) sheet.replaceChildren();
      path = last = 0;
      drawn = false;
      // Upcoming floating words need an anchor before the pen arrives.
      if (floating) step();
    },
    dispose() {
      stop();
      transforms.disconnect();
      if (floating) highlighterAnchors.delete(floating);
      cancelBatched(read);
    },
  };
}
