import { useLayoutEffect, type RefObject } from "react";

export function useAnchoredPopover(view: Window, open: boolean, trigger: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>, { matchWidth = false, alignRightTo, joined = false }:
  { matchWidth?: boolean; alignRightTo?: string | true; joined?: boolean } = {}) {
  useLayoutEffect(() => {
    const element = panel.current;
    const button = trigger.current;
    if (!open || !element || !button || !element.showPopover) return;
    if (!element.matches(":popover-open")) element.showPopover(alignRightTo ? { source: button } : undefined);
    const owner = button.ownerDocument.defaultView ?? view;
    const place = () => {
      const gap = joined ? 0 : 8;
      const box = button.getBoundingClientRect();
      // Creator can be zoomed independently of the Spotify window.
      const zoom = joined ? (element.currentCSSZoom || 1) : 1;
      const above = box.top / zoom - gap;
      const below = (owner.innerHeight - box.bottom) / zoom - gap;
      if (matchWidth) element.style.width = `${box.width / zoom}px`;
      const opensAbove = matchWidth ? below < Math.min(element.scrollHeight, 224) && above > below : above >= below;
      const aligned = typeof alignRightTo === "string" ? element.querySelector(alignRightTo) : null;
      const rightOffset = aligned ? aligned.getBoundingClientRect().right - element.getBoundingClientRect().left : element.offsetWidth;
      const anchorLeft = alignRightTo ? box.right - rightOffset : box.left / zoom;
      const left = Math.max(gap, Math.min(anchorLeft, owner.innerWidth / zoom - element.offsetWidth - gap));
      element.style.left = `${left}px`;
      element.style.top = opensAbove ? "auto" : `${box.bottom / zoom + gap}px`;
      element.style.bottom = opensAbove ? `${owner.innerHeight / zoom - above}px` : "auto";
      const available = `${Math.max(0, (opensAbove ? above : below) - gap)}px`;
      if (matchWidth) element.style.setProperty("--popover-available-height", available);
      else element.style.maxHeight = available;
      element.style.setProperty("--playbar-popover-anchor", `${box.left + box.width / 2 - left}px`);
      element.dataset.side = opensAbove ? "above" : "below";
      if (joined) button.dataset.joined = element.dataset.side;
    };
    place();
    const observer = new (owner as Window & typeof globalThis).ResizeObserver(place);
    observer.observe(button);
    if (button.parentElement) observer.observe(button.parentElement);
    const root = button.getRootNode();
    if (joined) root.addEventListener("scroll", place, true);
    observer.observe(element);
    owner.addEventListener("resize", place);
    owner.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      if (joined) {
        root.removeEventListener("scroll", place, true);
        delete button.dataset.joined;
      }
      owner.removeEventListener("resize", place);
      owner.removeEventListener("scroll", place, true);
      if (element.matches(":popover-open")) element.hidePopover();
    };
  }, [open, panel, trigger, view, matchWidth, alignRightTo, joined]);
}
