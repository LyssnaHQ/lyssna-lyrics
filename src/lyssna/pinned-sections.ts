import type { Line } from "./types";

/** Where a heading rests below the top of the lyrics. */
const restTop = (height: number) => Math.min(32, Math.max(14, height * 0.03));
/** Lyrics fade out over this share of the view, below the pinned heading. */
const FADE = 0.1;

/** Keep rests within a section, but leave gaps between sections unpinned.
 * Backing vocals can start before their lead or finish after it. */
export function timedSections(lines: Line[], ends: number[]) {
  const sections: { index: number; start: number; end: number }[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line.section) {
      sections.push({ index, start: line.start_ms, end: ends[index] });
    } else if (sections.length) {
      const section = sections[sections.length - 1];
      section.start = Math.min(section.start, line.start_ms);
      section.end = Math.max(section.end, ends[index]);
    }
  }
  return sections;
}

/** Only the active heading has a copy above the fade. The next heading
 * can push it away while continuing to scroll with its own lyrics. */
export function drawPinnedHeading(
  scroll: HTMLElement,
  layer: HTMLElement,
  heading: HTMLElement,
  next?: HTMLElement,
) {
  const copy = layer.firstElementChild as HTMLElement;
  const view = layer.getBoundingClientRect();
  const scale = view.width / layer.offsetWidth || 1;
  const viewHeight = scroll.clientHeight;
  const rest = restTop(viewHeight);
  const height = heading.offsetHeight;
  const top = (heading.getBoundingClientRect().top - view.top) / scale;
  const pinned = top < rest + height + viewHeight * FADE;
  const limit = pinned && next ? (next.getBoundingClientRect().top - view.top) / scale - height * 1.25 : Infinity;
  const drawn = Math.min(Math.max(top, rest), limit);
  const shown = pinned && drawn > -height;
  heading.toggleAttribute("data-pinned", pinned);
  copy.toggleAttribute("data-shown", shown);
  if (shown) {
    copy.style.translate = `0 ${drawn}px`;
    copy.style.opacity = `${Math.min(1, (drawn + height) / (rest + height))}`;
  }
  const wanted = shown ? `${Math.round(rest + height)}px` : "0px";
  if (scroll.style.getPropertyValue("--section-room") !== wanted)
    scroll.style.setProperty("--section-room", wanted);
}
