import { onVisibilityChange } from "./listen";
import { useLayoutEffect, useState } from "react";

export function pageZoom(view: Window) {
  // Chromium reports outerWidth before page zoom and innerWidth after it.
  // Snap common display scales to avoid jitter from rounded window dimensions.
  const ratio = view.devicePixelRatio;
  if (view.document.hidden || !view.innerWidth || !view.outerWidth || !ratio) return 1;
  const zoom = view.outerWidth / view.innerWidth;
  // A minimized window can report a tiny frame around a full-size viewport.
  // Treat that as an unknown zoom instead of enlarging every lyric by 10x or more.
  if (zoom < 0.25 || zoom > 5) return 1;
  const scale = ratio / zoom;
  const backing = Math.round(scale * 4) / 4;
  if (backing < 0.75 || backing > 5 || Math.abs(scale - backing) > 0.05) return 1;
  return ratio / backing;
}

export function useDisplayScale(view: Window, measure: (view: Window) => number) {
  const [scale, setScale] = useState(() => measure(view));
  useLayoutEffect(() => {
    let resolution: MediaQueryList;
    let frame: number | undefined;
    const update = () => {
      if (!view.document.hidden) setScale(measure(view));
    };
    // Restoring Spotify doesn't always resize its content area. Let the
    // window frame settle before reading the outer dimensions again.
    const restore = () => {
      if (frame !== undefined) view.cancelAnimationFrame(frame);
      if (!view.document.hidden) frame = view.requestAnimationFrame(update);
    };
    function watchResolution() {
      const { width, height } = view.screen;
      resolution = view.matchMedia(`(resolution: ${view.devicePixelRatio}dppx) and (device-width: ${width}px) and (device-height: ${height}px)`);
      resolution.addEventListener("change", watchResolution, { once: true });
      update();
    }
    watchResolution();
    view.addEventListener("resize", update);
    view.addEventListener("focus", restore);
    view.addEventListener("pageshow", restore);
    const stopVisibility = onVisibilityChange(restore, view.document);
    return () => {
      if (frame !== undefined) view.cancelAnimationFrame(frame);
      stopVisibility();
      view.removeEventListener("pageshow", restore);
      view.removeEventListener("focus", restore);
      view.removeEventListener("resize", update);
      resolution.removeEventListener("change", watchResolution);
    };
  }, [view, measure]);
  return scale;
}
