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
