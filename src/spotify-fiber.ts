// Spotify attaches its React tree to host elements under a renderer-specific key.
export function spotifyFiberKey(element: Element) {
  return Object.keys(element).find(key => key.startsWith("__reactFiber$"));
}

export function spotifyFiber<T>(element: Element | null) {
  if (!element) return;
  const key = spotifyFiberKey(element);
  if (key) return (element as unknown as Record<string, T>)[key];
}
