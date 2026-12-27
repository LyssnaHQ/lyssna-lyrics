import { fixed } from "./motion-format";
const cycleMs = 8000;
const paintSelector = ".lyric-paint, .highlighter-piece:not(.emphasis), .highlighter-piece > .lyric-letter";
const textLayers = ".lyric-main, .lyric-romanization, .lyric-translation";

export function rainbowMode(enabled: boolean, reduceMotion: boolean) {
  return enabled ? (reduceMotion ? "static" : "animated") : undefined;
}

function setPaint(element: HTMLElement, property: string, value: string) {
  if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
}

/** Anchor every glyph's paint to the text block's left edge, even across bidi runs. */
export function alignRainbowText(blocks: Iterable<HTMLElement>) {
  const offsets: [HTMLElement, number][] = [];
  const glow: [HTMLElement, number][] = [];
  for (const block of blocks) {
    const view = block.ownerDocument.defaultView;
    if (!view) continue;
    const period = Math.min(780, Math.max(240, view.innerWidth * 0.65));
    const phrase = parseFloat(block.style.getPropertyValue("--rainbow-phrase-x")) || 0;
    const phraseX = phrase ? -phrase * parseFloat(view.getComputedStyle(block).fontSize) : 0;
    const hueAt = (x: number) => 20 + (x + phraseX) * 360 / period;
    if (block.classList.contains("gravity-word")) glow.push([block, hueAt(block.offsetWidth / 2)]);
    for (const piece of block.querySelectorAll<HTMLElement>(paintSelector)) {
      let left = piece.offsetLeft;
      for (let parent = piece.offsetParent as HTMLElement | null; parent && parent !== block; parent = parent.offsetParent as HTMLElement | null) {
        left += parent.offsetLeft;
      }
      offsets.push([piece, left]);
      const glyph = piece.classList.contains("lyric-letter") ? piece : piece.parentElement;
      if (glyph?.matches(".lyric-letter, .lyric-syllable")) glow.push([glyph, hueAt(left + piece.offsetWidth / 2)]);
    }
  }
  for (const [piece, left] of offsets) setPaint(piece, "--rainbow-x", `${-left}px`);
  for (const [glyph, hue] of glow) setPaint(glyph, "--rainbow-glow-ink", `oklch(0.82 0.15 ${fixed(hue, 2)})`);
}

// Word layout effects queue their first measurement. Flush once from the
// stage after all children have committed so one write cannot force the
// next word to lay out again. Subsequent size changes arrive together.
export function gravityRainbow() {
  const pending = new Set<HTMLElement>();
  let resize: ResizeObserver | undefined;
  return {
    observe(word: HTMLElement) {
      pending.add(word);
      const observer = resize ??= new ResizeObserver(entries =>
        alignRainbowText(entries.map(entry => entry.target as HTMLElement)));
      observer.observe(word);
      return () => {
        pending.delete(word);
        observer.unobserve(word);
      };
    },
    flush() {
      if (!pending.size) return;
      alignRainbowText(pending);
      pending.clear();
    },
  };
}

export function watchLyricRows(scroll: HTMLElement, rainbow: boolean) {
  const view = scroll.ownerDocument.defaultView;
  if (!view) return;
  const visible = new Set<HTMLElement>();
  const selector = rainbow ? ".lyric-line, .lyric-section, .lyric-wait, .lyric-end-credits" : ".lyric-line, .lyric-section";
  const rows = scroll.querySelectorAll<HTMLElement>(selector);
  const align = (lines: Iterable<HTMLElement>) => alignRainbowText(Array.from(lines).flatMap(line =>
    Array.from(line.querySelectorAll<HTMLElement>(textLayers))));
  const alignVisible = () => align(visible);
  // Observing a newly visible row already delivers its first size. Only
  // measure that row, not every other glyph on screen as the song scrolls.
  const resize = rainbow ? new view.ResizeObserver(entries => {
    align(entries.map(entry => entry.target as HTMLElement).filter(line => visible.has(line)));
  }) : undefined;
  const releasePaint = (row: HTMLElement) => {
    row.style.removeProperty("--rainbow-delay");
    for (const piece of row.querySelectorAll<HTMLElement>(paintSelector)) {
      piece.style.removeProperty("--rainbow-x");
      (piece.classList.contains("lyric-letter") ? piece : piece.parentElement)?.style.removeProperty("--rainbow-glow-ink");
    }
  };
  const observer = new view.IntersectionObserver(entries => {
    const delay = `${-(view.performance.now() % cycleMs)}ms`;
    for (const { target, isIntersecting } of entries) {
      const row = target as HTMLElement;
      row.toggleAttribute("data-lyric-near", isIntersecting);
      if (!resize) continue;
      if (isIntersecting) {
        if (row.classList.contains("lyric-line")) {
          visible.add(row);
          resize.observe(row);
        }
        row.style.setProperty("--rainbow-delay", delay);
      } else {
        if (visible.delete(row)) resize.unobserve(row);
        if (row.style.getPropertyValue("--rainbow-delay")) releasePaint(row);
      }
    }
  }, { root: scroll, rootMargin: "64px 0px" });
  for (const row of rows) observer.observe(row);
  if (rainbow) {
    view.addEventListener("resize", alignVisible);
    scroll.ownerDocument.fonts.addEventListener("loadingdone", alignVisible);
  }
  return () => {
    observer.disconnect();
    resize?.disconnect();
    view.removeEventListener("resize", alignVisible);
    scroll.ownerDocument.fonts.removeEventListener("loadingdone", alignVisible);
    for (const row of rows) {
      row.removeAttribute("data-lyric-near");
      if (rainbow && row.style.getPropertyValue("--rainbow-delay")) releasePaint(row);
    }
  };
}
