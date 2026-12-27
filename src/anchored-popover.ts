import { isString } from "./value-types";
import { useLayoutEffect, type RefObject } from "react";
import { focusFirstButton } from "./focus";

export function showContextMenu(menu: HTMLElement, { x, y }: { x: number; y: number }, view: Window, source?: HTMLElement) {
  if (!menu.matches(":popover-open")) menu.showPopover(source ? { source } : undefined);
  menu.style.left = `${Math.max(8, Math.min(x, view.innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, view.innerHeight - menu.offsetHeight - 8))}px`;
  focusFirstButton(menu);
}

// A queued close can arrive after the menu has reopened.
export function popoverClosed(event: { newState: string; currentTarget: Element }, panel: Element | null = event.currentTarget) {
  return event.newState === "closed" && !panel?.matches(":popover-open");
}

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
      const aligned = isString(alignRightTo) ? element.querySelector(alignRightTo) : null;
      const width = element.offsetWidth;
      const rightOffset = aligned ? aligned.getBoundingClientRect().right - element.getBoundingClientRect().left : width;
      const anchorLeft = alignRightTo ? box.right - rightOffset : box.left / zoom;
      const left = Math.max(gap, Math.min(anchorLeft, owner.innerWidth / zoom - width - gap));
      element.style.left = `${left}px`;
      element.style.top = opensAbove ? "auto" : `${box.bottom / zoom + gap}px`;
      element.style.bottom = opensAbove ? `${owner.innerHeight / zoom - above}px` : "auto";
      const available = `${Math.max(0, (opensAbove ? above : below) - gap)}px`;
      if (matchWidth) element.style.setProperty("--popover-available-height", available);
      else element.style.maxHeight = available;
      element.style.setProperty("--playbar-popover-anchor", `${box.left + box.width / 2 - left}px`);
      const side = opensAbove ? "above" : "below";
      if (element.dataset.side !== side) element.dataset.side = side;
      if (joined && button.dataset.joined !== side) button.dataset.joined = side;
    };
    place();
    const observer = new (owner as Window & typeof globalThis).ResizeObserver(place);
    observer.observe(button);
    if (button.parentElement) observer.observe(button.parentElement);
    // Window capture already sees document scrolls. Shadow roots need their own listener.
    const root = joined ? button.getRootNode() : undefined;
    const localRoot = root === owner.document ? undefined : root;
    localRoot?.addEventListener("scroll", place, true);
    observer.observe(element);
    owner.addEventListener("resize", place);
    owner.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      localRoot?.removeEventListener("scroll", place, true);
      if (joined) delete button.dataset.joined;
      owner.removeEventListener("resize", place);
      owner.removeEventListener("scroll", place, true);
      if (element.matches(":popover-open")) element.hidePopover();
    };
  }, [open, panel, trigger, view, matchWidth, alignRightTo, joined]);
}
