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
  syncWidth(): void;
  copy?: HTMLElement;
  navigation?: Element | null;
};

type SlideOptions = {
  origin: number;
  from: number;
  to?: number;
  distance?: number;
  panel?: HTMLElement;
  snapshot?: { layer: HTMLElement; offset: number };
};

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
  let previousLeft = initialLeft;
  const widthEffect = effects[0].effect;
  if (panel && placement) {
    const crop = { overflowX: "clip" };
    effects.push(placement.layout.animate([crop, crop], options));
  }
  let syncClip: ((width: number, scale: number) => void) | undefined;
  if (moving && edge) {
    // Chromium snaps each edge to a device pixel when it paints a layer.
    // Clip any fraction left over so the panel stays out of the gutter.
    const pixels = window.devicePixelRatio;
    const end = Math.round(edge.right * pixels);
    // Rounding a CSS pixel before rasterization can also cost half the
    // difference between a CSS and a device pixel on a scaled display.
    const overflow = (width: number) => {
      const paintedWidth = (end - Math.round((edge.right - width) * pixels)) / pixels;
      return Math.max(0, width - paintedWidth, 0.5 - 0.5 / pixels);
    };
    let extra = overflow(edge.width);
    let scale = moving.currentCSSZoom || 1;
    const position = (shift: number, shifted: boolean) => {
      const offset = (value: number) => panel && shifted
        ? `calc(100% + ${(value - edge.width) / scale}px)` : value / scale + "px";
      return {
        translate: offset(shift),
        // Keep the signed offset. If a narrower replacement grows again,
        // the same width delta must reach both translation and clipping.
        clipPath: `inset(-100% ${offset(shift + extra)} -100% -100%)`,
      };
    };
    const start = snapshot ? snapshot.offset : from;
    const positions = () => [position(start, movingStart), position(start + to - from, movingEnd)];
    const movement = moving.animate(positions(), options);
    effects.push(movement);
    syncClip = (width, zoom) => {
      const next = overflow(width);
      if (next === extra && zoom === scale) return;
      extra = next;
      scale = zoom;
      if (movement.effect instanceof KeyframeEffect) movement.effect.setKeyframes(positions());
    };
  }
  // Keep compositor transforms and layout on the same timeline, even
  // when Spotify finishes mounting the panel partway through a frame.
  const start = performance.now();
  for (const effect of effects) effect.startTime = start;
  return {
    effects, origin, from, to, panel, navigation, content: panel?.firstElementChild,
    copy: snapshot?.layer,
    // CSS follows late panel measurements automatically. Record the same
    // endpoints before a host-driven removal makes the old panel unmeasurable.
    syncWidth() {
      const current = this.panel?.getBoundingClientRect().width;
      // Keep the viewport-based endpoint aligned if Library resizes too.
      if (navigation && slot.isConnected && widthEffect instanceof KeyframeEffect) {
        const left = slot.getBoundingClientRect().left;
        if (left !== previousLeft) {
          previousLeft = left;
          widthEffect.setKeyframes(widths(left - initialLeft));
        }
      }
      if (!current || !edge) return;
      syncClip?.(current, this.panel?.currentCSSZoom || 1);
      const delta = current - edge.width;
      this.origin = origin - delta;
      this.from = movingStart ? from + delta : from;
      this.to = movingEnd ? to + delta : to;
    },
  };
}
