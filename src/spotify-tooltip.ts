import { useLayoutEffect, useRef } from "react";

type SpotifyTooltipHost = {
  Spicetify?: {
    Tippy?(element: HTMLElement, options: Record<string, unknown>): { destroy(): void } | undefined;
    TippyProps?: Record<string, unknown>;
  };
};

export function attachSpotifyTooltip(element: HTMLElement, label: string) {
  const document = element.ownerDocument;
  const view = document.defaultView ?? window;
  const { Spicetify } = view as Window & SpotifyTooltipHost;
  element.removeAttribute("title");
  const native = Spicetify?.Tippy?.(element, { ...Spicetify.TippyProps, content: label, placement: "top" });
  if (native) return () => native.destroy();

  let popup: HTMLElement | undefined;
  let timer: number | undefined;
  function hide() {
    view.clearTimeout(timer);
    timer = undefined;
    popup?.remove();
    popup = undefined;
  }
  function show() {
    if (timer !== undefined || popup) return;
    timer = view.setTimeout(() => {
      timer = undefined;
      if (!element.isConnected) return;
      popup = document.createElement("div");
      popup.className = "lyssna-playbar-tooltip";
      popup.setAttribute("role", "tooltip");
      popup.textContent = label;
      document.body.append(popup);
      const anchor = element.getBoundingClientRect();
      const { width, height } = popup.getBoundingClientRect();
      popup.style.left = `${Math.max(8, Math.min(view.innerWidth - width - 8, anchor.left + (anchor.width - width) / 2))}px`;
      popup.style.top = `${Math.max(8, anchor.top - height - 8)}px`;
    }, 200);
  }
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  element.addEventListener("pointerenter", show, options);
  element.addEventListener("focus", show, options);
  element.addEventListener("pointerleave", hide, options);
  element.addEventListener("blur", hide, options);
  element.addEventListener("click", hide, options);
  element.addEventListener("keydown", event => { if (event.key === "Escape") hide(); }, options);
  view.addEventListener("resize", hide, options);
  return () => { listeners.abort(); hide(); };
}

export function useSpotifyTooltip(label: string, visible = true) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (visible && button.current) return attachSpotifyTooltip(button.current, label);
  }, [label, visible]);
  return button;
}
