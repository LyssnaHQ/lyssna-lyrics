import { followSung, sungRows } from "./tall-line";

interface ScrollLayout {
  container: HTMLElement;
  line: HTMLElement;
  first: HTMLElement | null;
  credits: HTMLElement | null;
  compact: boolean;
  captions: boolean;
  minimal?: boolean;
  harmonies: (HTMLElement | null)[];
  protectedLead: HTMLElement | null;
  floor?: number;
  /** Lyric time, for a line too tall for the sidebar. */
  time: number;
}

// The sidebar keeps one faded row above the active line. The expanded
// sidebar and the lyrics page both follow the centre of the active line.
export function measureLyricScroll({
  container, line, first, credits, compact, captions, minimal, harmonies, protectedLead, floor, time,
}: ScrollLayout) {
  let height = container.clientHeight;
  if (!height) return;
  let lineHeight = line.offsetHeight;
  if (!lineHeight) return;
  const card = compact && !captions && !container.closest(".lyric-preview.expanded");
  const focus = card ? Math.min(40, height * 0.14) : height / 2;
  const leadTop = card ? "8px" : captions || (!compact && container.closest(".lyrics-page")?.classList.contains("narrow"))
    ? `${Math.max(0, focus - (first?.offsetHeight ?? 0) / 2)}px`
    : minimal && !compact && container.closest(".immersive") ? "40%" : "28%";
  // Changing the inherited spacer can invalidate both measurements.
  if (container.style.getPropertyValue("--lead-top") !== leadTop) {
    container.style.setProperty("--lead-top", leadTop);
    height = container.clientHeight;
    if (!card) lineHeight = line.offsetHeight;
  }

  const end = container.scrollHeight - height;
  const lineTop = line.offsetTop;
  // A line too tall for the sidebar follows its words down, staying clear
  // of the bottom fade.
  const room = card ? height * 0.8 - focus : Infinity;
  const rows = lineHeight > room ? sungRows(line) : [];
  const sungAt = (at: number) => followSung(rows, at, lineHeight, room);
  const sung = sungAt(time);
  const base = Math.max(0, Math.min(end, lineTop + sung.offset + (card ? 0 : lineHeight / 2) - focus));
  let target = base;
  let leadLimit = end;
  if (harmonies.length || floor !== undefined) {
    // A backing part can advance the scroll without pushing the lead
    // above the top fade. Keep that advance until the lead catches up.
    if (protectedLead) leadLimit = Math.max(base, protectedLead.offsetTop + (protectedLead === line ? sung.singingTop : 0) - height * 0.10);
    target = Math.max(base, Math.min(leadLimit, floor ?? base));
    for (const harmony of harmonies) {
      const size = harmony?.offsetHeight;
      if (!size) continue;
      const top = harmony.offsetTop;
      const desired = top + (card ? 0 : size / 2) - focus;
      const candidate = Math.min(end, leadLimit, desired);
      if (!protectedLead || top + size <= candidate + height * 0.88)
        target = Math.max(target, candidate);
    }
    floor = target > base ? target : undefined;
  }

  // Sticky credits move their own offset. Measure from the preceding
  // row, then read footer styles only when the target reaches the credits.
  const above = credits?.previousElementSibling as HTMLElement | null;
  let beforeCredits: HTMLElement | undefined;
  let creditsTop = Infinity;
  if (credits && above) {
    const bottom = above.offsetTop + above.offsetHeight;
    if (bottom < target + height) {
      beforeCredits = above;
      creditsTop = bottom + (credits.offsetHeight + (parseFloat(getComputedStyle(credits).marginTop) || 0)) - height;
      target = Math.max(target, Math.min(end, leadLimit, lineTop - (card ? focus : 0)));
    }
  }
  return { height, end, target, floor, beforeCredits, creditsTop, sung, sungAt };
}
