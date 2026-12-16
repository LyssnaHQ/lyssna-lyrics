import { useLayoutEffect, useState } from "react";

export function pageZoom(view: Window) {
  // Chromium reports outerWidth before page zoom and innerWidth after it.
  // Snap common display scales to avoid jitter from rounded window dimensions.
  const ratio = view.devicePixelRatio;
  if (!view.innerWidth || !view.outerWidth || !ratio) return 1;
  const zoom = view.outerWidth / view.innerWidth;
  const scale = ratio / zoom;
  const backing = Math.round(scale * 4) / 4;
  if (backing < 0.75 || Math.abs(scale - backing) > 0.05) return 1;
  return ratio / backing;
}

export function useDisplayScale(view: Window, measure: (view: Window) => number) {
  const [scale, setScale] = useState(() => measure(view));
  useLayoutEffect(() => {
    let resolution: MediaQueryList;
    const update = () => setScale(measure(view));
    function watchResolution() {
      const { width, height } = view.screen;
      resolution = view.matchMedia(`(resolution: ${view.devicePixelRatio}dppx) and (device-width: ${width}px) and (device-height: ${height}px)`);
      resolution.addEventListener("change", watchResolution, { once: true });
      update();
    }
    watchResolution();
    view.addEventListener("resize", update);
    return () => {
      view.removeEventListener("resize", update);
      resolution.removeEventListener("change", watchResolution);
    };
  }, [view, measure]);
  return scale;
}
