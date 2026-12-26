/** Keep Spotify's scroll position when moving focus or returning it to a trigger. */
export function focusWithoutScroll(element: HTMLElement | null | undefined) {
  return element?.focus({ preventScroll: true });
}

export function focusFirstButton(container: ParentNode) {
  return focusWithoutScroll(container.querySelector("button"));
}
