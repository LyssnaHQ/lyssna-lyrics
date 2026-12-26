// These labels have no React children. Keep one text node so playback ticks
// don't look like structural changes to Spotify's layout observers.
export function setTimeLabel(label: HTMLElement | null, text: string) {
  if (!label) return;
  const child = label.firstChild;
  if (child?.nodeType !== Node.TEXT_NODE || child.nextSibling) label.textContent = text;
  else if (child.nodeValue !== text) child.nodeValue = text;
}
