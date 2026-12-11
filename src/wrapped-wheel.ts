export function watchWrappedWheel(surface: HTMLElement, move: (x: number, y: number, time: number) => void, horizontalOnly = false) {
  const wheel = (event: WheelEvent) => {
    if (event.ctrlKey || (!event.deltaX && !event.deltaY)) return;
    if (horizontalOnly && Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    event.stopPropagation();
    const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? surface.clientWidth : 1;
    move(event.deltaX * scale, event.deltaY * scale, event.timeStamp);
  };
  surface.addEventListener("wheel", wheel, { passive: false });
  return () => surface.removeEventListener("wheel", wheel);
}
