import { findSidebarLayout } from "./creator/review-sidebar";

const timing = { duration: 340, easing: "cubic-bezier(0.3, 0, 0.47, 1)", fill: "both" } as const;

function remainingTiming(travel: number, distance: number) {
  const fraction = Math.min(1, Math.abs(travel) / Math.max(1, Math.abs(distance)));
  return { ...timing, duration: timing.duration * Math.sqrt(fraction) };
}

export type Slide = {
  effects: Animation[];
  origin: number;
  from: number;
  to: number;
  panel?: HTMLElement;
  content?: Element | null;
  width: number;
  copy?: HTMLElement;
  library?: ResizeObserver;
};

type SlideOptions = {
  origin: number;
  from: number;
  to?: number;
  distance?: number;
  panel?: HTMLElement;
  snapshot?: { layer: HTMLElement; offset: number };
};

// The host may finish measuring its panel after the slide starts. CSS
// follows that width automatically. Match it before capturing a reversal.
export function slideOffset(slide: Slide, main: HTMLElement) {
  const width = slide.panel?.getBoundingClientRect().width ?? 0;
  const delta = width - slide.width;
  if (delta) {
    slide.width = width;
    slide.origin -= delta;
    if (slide.from !== 0 || slide.to === 0) slide.from += delta;
    if (slide.to !== 0) slide.to += delta;
  }
  return main.getBoundingClientRect().right - slide.origin;
}

// Both Spotify bars span the whole grid. Changing its column total, even
// by one gap, moves the controls. Only resize the main grid item.
export function startSlide(main: HTMLElement, {
  origin, from, to = 0, distance, panel, snapshot,
}: SlideOptions): Slide {
  const options = distance === undefined ? timing : remainingTiming(to - from, distance);
  const placement = findSidebarLayout(main);
  const slot = placement?.mainSlot ?? main;
  const navigation = placement?.layout.querySelector(":scope > .Root__nav-bar");
  const initialLeft = navigation ? slot.getBoundingClientRect().left : 0;
  const zoom = slot.currentCSSZoom || 1;
  const width = parseFloat(getComputedStyle(slot).width);
  // The closed edge follows the viewport. The open edge follows the
  // grid track, including width changes partway through the slide.
  const viewport = window.innerWidth;
  const moving = panel ?? snapshot?.layer;
  const edge = moving?.getBoundingClientRect();
  const scale = moving?.currentCSSZoom || 1;
  const movingStart = from !== 0 || to === 0;
  const movingEnd = to !== 0;
  const size = (shift: number, shifted: boolean) => {
    const limit = `${100 / zoom}vw - ${(viewport - shift) / zoom - width}px`;
    if (!panel) return { maxWidth: `calc(${limit})` };
    // Preserve a percentage at both ends so the live item doesn't
    // contribute an intrinsic minimum width to Spotify's grid.
    return { width: shifted ? `calc(0% + ${limit})` : "100%" };
  };
  const widths = (delta: number) => [size(from - delta, movingStart), size(to - delta, movingEnd)];
  const effects = [slot.animate(widths(0), options)];
  let library: ResizeObserver | undefined;
  const widthEffect = effects[0].effect;
  if (navigation && widthEffect instanceof KeyframeEffect) {
    // The percentage endpoint follows the grid. Keep the viewport-based
    // endpoint aligned too if Library changes width during this slide.
    let previousLeft = initialLeft;
    library = new ResizeObserver(() => {
      const left = slot.getBoundingClientRect().left;
      if (left === previousLeft || !slot.isConnected) return;
      previousLeft = left;
      widthEffect.setKeyframes(widths(left - initialLeft));
    });
    library.observe(navigation);
  }
  if (panel && placement) {
    const crop = { overflowX: "clip" };
    effects.push(placement.layout.animate([crop, crop], options));
  }
  if (moving && edge) {
    // Chromium snaps each edge to a device pixel when it paints a layer.
    // Clip any fraction left over so the panel stays out of the gutter.
    const pixels = window.devicePixelRatio;
    const paintedWidth = (Math.round(edge.right * pixels) - Math.round(edge.left * pixels)) / pixels;
    // Rounding a CSS pixel before rasterization can also cost half the
    // difference between a CSS and a device pixel on a scaled display.
    const extra = Math.max(0, edge.width - paintedWidth, 0.5 - 0.5 / pixels);
    const position = (shift: number, shifted: boolean) => {
      const offset = (value: number) => panel && shifted
        ? `calc(100% + ${(value - edge.width) / scale}px)` : value / scale + "px";
      return {
        translate: offset(shift),
        clipPath: `inset(-100% ${offset(Math.max(0, shift + extra))} -100% -100%)`,
      };
    };
    const start = snapshot ? snapshot.offset : from;
    effects.push(moving.animate([
      position(start, movingStart), position(start + to - from, movingEnd),
    ], options));
  }
  // Keep compositor transforms and layout on the same timeline, even
  // when Spotify finishes mounting the panel partway through a frame.
  const start = performance.now();
  for (const effect of effects) effect.startTime = start;
  return {
    effects, origin, from, to, panel, library, content: panel?.firstElementChild,
    width: edge?.width ?? 0, copy: snapshot?.layer,
  };
}
