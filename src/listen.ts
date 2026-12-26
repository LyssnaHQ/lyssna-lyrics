type Options = boolean | AddEventListenerOptions;
type Remove = () => void;

export function listen<K extends keyof WindowEventMap>(
  target: Window, type: K, listener: (event: WindowEventMap[K]) => void, options?: Options,
): Remove;
export function listen<K extends keyof DocumentEventMap>(
  target: Document, type: K, listener: (event: DocumentEventMap[K]) => void, options?: Options,
): Remove;
export function listen<K extends keyof HTMLElementEventMap>(
  target: HTMLElement, type: K, listener: (event: HTMLElementEventMap[K]) => void, options?: Options,
): Remove;
export function listen(target: EventTarget, type: string, listener: EventListener, options?: Options): Remove;
export function listen(target: EventTarget, type: string, listener: EventListener, options?: Options) {
  target.addEventListener(type, listener, options);
  return () => target.removeEventListener(type, listener, options);
}

/** Spotify may deliver a shortcut on release alone. Clear held keys on blur. */
export function captureKeys(view: Window, onKey: (event: KeyboardEvent) => void, reset: () => void) {
  view.addEventListener("keydown", onKey, true);
  view.addEventListener("keyup", onKey, true);
  view.addEventListener("blur", reset);
  return () => {
    view.removeEventListener("keydown", onKey, true);
    view.removeEventListener("keyup", onKey, true);
    view.removeEventListener("blur", reset);
  };
}
