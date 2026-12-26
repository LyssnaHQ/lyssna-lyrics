import { useLayoutEffect, useRef } from "react";
import type { Place } from "./world-midnights";

type Box = { x: number; y: number; w: number; h: number };

// Try the widest labels first. Choose the clearest of several scattered spots
// for each flag and name, keeping the greeting and year clear in the middle.
function scatter(width: number, height: number, centre: Box, labels: Box[], scale: number) {
  const occupied = [centre];
  let seed = labels.length;
  function nextSeed(value: number) {
    return (Math.imul(value, 1664525) + 1013904223) >>> 0;
  }
  for (const label of labels) {
    const w = label.w * scale;
    const h = label.h * scale;
    const roomX = width - w - h;
    const roomY = height - 2 * h;
    if (roomX < 0 || roomY < 0) return false;
    let best = 0;
    for (let attempt = 0; attempt < 120; attempt++) {
      seed = nextSeed(seed);
      const x = h / 2 + seed / 4294967296 * roomX;
      seed = nextSeed(seed);
      const y = h / 2 + seed / 4294967296 * roomY;
      let clearance = Infinity;
      for (const box of occupied) {
        const gap = Math.max(box.x - x - w, x - box.x - box.w, box.y - y - h, y - box.y - box.h);
        clearance = Math.min(clearance, gap);
        if (clearance <= best) break;
      }
      if (clearance > best) {
        best = clearance;
        label.x = x;
        label.y = y;
      }
    }
    if (best < h * 0.18) return false;
    occupied.push({ x: label.x, y: label.y, w, h });
  }
  return true;
}

export function NewYearPlaces({ places, motion, leaving }: {
  places: Place[]; motion: boolean; leaving: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const layer = ref.current!;
    const finale = layer.parentElement?.querySelector<HTMLElement>(".new-year-finale");
    if (!finale) return;
    const nodes = Array.from(layer.querySelectorAll<HTMLElement>(".new-year-place"));
    function layout() {
      if (!finale) return;
      const width = layer.clientWidth;
      const height = layer.clientHeight;
      const w = finale.offsetWidth;
      const h = finale.offsetHeight;
      const centre = { x: (width - w) / 2, y: (height - h) / 2, w, h };
      const labels = nodes.map(node => ({
        node, x: 0, y: 0, w: node.offsetWidth, h: node.offsetHeight,
      })).sort((a, b) => b.w - a.w);
      layer.style.visibility = "hidden";
      for (let scale = 1; scale > 0.1; scale *= 0.9) {
        if (!scatter(width, height, centre, labels, scale)) continue;
        for (const { node, x, y } of labels) {
          node.style.left = x + "px";
          node.style.top = y + "px";
          node.style.scale = String(scale);
        }
        layer.style.visibility = "visible";
        break;
      }
    }
    const observer = new ResizeObserver(layout);
    for (const node of [layer, finale, ...nodes]) observer.observe(node);
    return () => observer.disconnect();
  }, [places]);

  return (
    <div ref={ref} className="new-year-scatter" aria-hidden="true"
      data-motion={motion || undefined} data-leaving={leaving || undefined}>
      {places.map(({ name, Flag }, i) => (
        <span key={i} className="new-year-place" style={{ animationDelay: ((i * 137) % 850) + "ms" }}>
          {Flag && <Flag />}
          {name}
        </span>
      ))}
    </div>
  );
}
