import { listen } from "../../listen";

export function createOverlay(markup: string) {
  const holder = document.createElement("div");
  holder.innerHTML = markup;
  return holder.firstElementChild as HTMLDivElement;
}

// Only visible overlays need to follow the playbar during scroll and resize.
export function positionAbove(button: HTMLElement, root: HTMLDivElement, picker = false) {
  const edge = picker ? 16 : 8;
  const gap = picker ? 14 : 10;

  function position(event?: Event) {
    if (!root.isConnected || !button.isConnected) return;
    if (event?.target instanceof Element && !event.target.contains(button)) return;
    const rect = button.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    const width = picker ? box.width || 336 : box.width;
    const height = picker ? box.height || 320 : box.height;
    const left = rect.left + rect.width / 2 - width / 2;
    root.style.left = Math.max(edge, Math.min(window.innerWidth - width - edge, left)) + "px";
    root.style.top = Math.max(edge, rect.top - height - gap) + "px";
  }

  position();
  const stopResize = listen(window, "resize", position);
  const stopScroll = listen(window, "scroll", position, true);
  return {
    root, button, position,
    remove() {
      stopResize();
      stopScroll();
      root.remove();
    },
  };
}
