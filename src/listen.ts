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

export function onVisibilityChange(update: () => void, page = document) {
  return listen(page, "visibilitychange", update);
}

/** Listen for future cancellation. Callers handle already aborted signals. */
export function onAbort(signal: AbortSignal | null | undefined, cancel: () => void) {
  return signal ? listen(signal, "abort", cancel, { once: true }) : () => {};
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

// Accept both native events and React's synthetic events.
export function preventDefault(event: Pick<Event, "preventDefault">) {
  event.preventDefault();
}

export function stopPropagation(event: Pick<Event, "stopPropagation">) {
  event.stopPropagation();
}

export function cancelEvent(event: Pick<Event, "preventDefault" | "stopPropagation">) {
  event.preventDefault();
  event.stopPropagation();
}

export function hideBrokenImage(event: { currentTarget: HTMLImageElement }) {
  event.currentTarget.hidden = true;
}

export function blurOnEnter(event: { key: string; currentTarget: HTMLInputElement }) {
  if (event.key === "Enter") event.currentTarget.blur();
}

// Host shortcuts may also have listeners on the same target.
export function cancelImmediateEvent(event: Event) {
  event.preventDefault();
  event.stopImmediatePropagation();
}
