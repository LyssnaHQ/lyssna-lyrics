const cycleMs = 8000;
const textLayers = ".lyric-main, .lyric-romanization, .lyric-translation";

/** Anchor every glyph's paint to the text block's left edge, even across bidi runs. */
export function alignRainbowText(blocks: Iterable<HTMLElement>) {
  const offsets: [HTMLElement, number][] = [];
  for (const block of blocks) {
    for (const piece of block.querySelectorAll<HTMLElement>(".lyric-paint, .highlighter-piece")) {
      let left = piece.offsetLeft;
      for (let parent = piece.offsetParent; parent instanceof HTMLElement && parent !== block; parent = parent.offsetParent) {
        left += parent.offsetLeft;
      }
      offsets.push([piece, left]);
    }
  }
  for (const [piece, left] of offsets) {
    const value = `${-left}px`;
    if (piece.style.getPropertyValue("--rainbow-x") !== value) piece.style.setProperty("--rainbow-x", value);
  }
}

export function watchRainbowLines(scroll: HTMLElement) {
  const view = scroll.ownerDocument.defaultView;
  if (!view) return;
  const visible = new Set<HTMLElement>();
  const lines = Array.from(scroll.querySelectorAll<HTMLElement>(".lyric-line"));
  const alignVisible = () => alignRainbowText(Array.from(visible).flatMap(line =>
    Array.from(line.querySelectorAll<HTMLElement>(textLayers))));
  const resize = new view.ResizeObserver(alignVisible);
  resize.observe(scroll);
  const observer = new view.IntersectionObserver(entries => {
    const delay = `${-(view.performance.now() % cycleMs)}ms`;
    for (const { target, isIntersecting } of entries) {
      const line = target as HTMLElement;
      if (isIntersecting) {
        visible.add(line);
        resize.observe(line);
        line.style.setProperty("--rainbow-delay", delay);
      } else {
        visible.delete(line);
        resize.unobserve(line);
      }
      line.toggleAttribute("data-rainbow-visible", isIntersecting);
    }
    alignVisible();
  }, { root: scroll, rootMargin: "64px 0px" });
  for (const line of lines) observer.observe(line);
  scroll.ownerDocument.fonts.addEventListener("loadingdone", alignVisible);
  return () => {
    observer.disconnect();
    resize.disconnect();
    scroll.ownerDocument.fonts.removeEventListener("loadingdone", alignVisible);
    for (const line of lines) line.removeAttribute("data-rainbow-visible");
  };
}
