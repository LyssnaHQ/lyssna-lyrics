const gap = 12;
const minimumLyricsWidth = 160;

export function observeWrappedFooter(footer: HTMLDivElement) {
  const view = footer.parentElement;
  if (!view) return;

  const story = view.querySelector<HTMLElement>(".wrapped-stage > .wrapped-story");
  const words = story?.matches(".with-media:not(.album-ranking-story)")
    ? story.querySelector<HTMLElement>(":scope > .wrapped-words") : null;
  const cards = story?.querySelector<HTMLElement>(".wrapped-cards");
  const panel = footer.querySelector<HTMLElement>(".wrapped-now:not([data-exiting])");
  const panelContent = panel?.querySelector<HTMLElement>(".wrapped-now-content");
  if (!panel || !panelContent) return;

  const update = () => {
    const footerBounds = footer.getBoundingClientRect();
    const left = footerBounds.left + panel.offsetLeft;
    const bottom = footerBounds.top + panel.offsetTop + panel.offsetHeight;
    const top = bottom - panelContent.offsetHeight - (panel.offsetHeight - panel.clientHeight);
    const columnWidth = parseFloat(getComputedStyle(footer).gridTemplateColumns);
    const preferredWidth = parseFloat(getComputedStyle(panel).getPropertyValue("--wrapped-now-width"));
    const right = left + Math.min(columnWidth, preferredWidth);
    const clearance = Math.max(footer.offsetHeight, view.getBoundingClientRect().bottom - top) + gap;
    view.style.setProperty("--wrapped-lyrics-clearance", `${clearance}px`);

    if (story && words && view.clientWidth >= 821) {
      const bounds = story.getBoundingClientRect();
      // Offset positions stay put while the text animates to its new position.
      const wordsLeft = bounds.left + words.offsetLeft - story.scrollLeft;
      const wordsTop = bounds.top + words.offsetTop - story.scrollTop;
      let lift = 0;
      for (const item of words.children) {
        if (!(item instanceof HTMLElement)) continue;
        const itemLeft = wordsLeft + item.offsetLeft - words.scrollLeft;
        const itemTop = wordsTop + item.offsetTop - words.scrollTop;
        const itemBottom = Math.min(itemTop + item.offsetHeight, wordsTop + words.clientHeight);
        const overhang = item.classList.contains("boxed") ? 24 : 0;
        if (itemLeft - overhang < right && itemLeft + item.offsetWidth > left && itemTop < bottom && itemBottom > top) {
          lift = Math.max(lift, itemBottom - top + gap);
        }
      }
      const roomAbove = wordsTop - bounds.top - parseFloat(getComputedStyle(story).paddingTop);
      words.style.setProperty("--wrapped-words-lift", `${Math.max(0, Math.min(lift, roomAbove))}px`);
    }

    if (cards && panel.querySelector(".wrapped-captions")) {
      const card = cards.querySelector(".wrapped-card");
      const cardsBounds = cards.getBoundingClientRect();
      const firstColumn = Math.max(cardsBounds.left, card?.getBoundingClientRect().left ?? cardsBounds.left);
      // When there is no readable width to the left, make room below the cards.
      const needsRow = firstColumn - left < minimumLyricsWidth + gap;
      let width = needsRow ? minimumLyricsWidth : preferredWidth;
      if (!needsRow) {
        for (const item of cards.querySelectorAll(".wrapped-card > canvas, .wrapped-card-wait, .wrapped-card button")) {
          const bounds = item.getBoundingClientRect();
          const edge = Math.max(bounds.left, cardsBounds.left);
          if (edge < right && bounds.right > left && bounds.right > cardsBounds.left && bounds.top < bottom && bounds.bottom > top) {
            width = Math.min(width, edge - left - gap);
          }
        }
      }
      footer.style.setProperty("--wrapped-card-lyrics-width", `${Math.max(minimumLyricsWidth, width)}px`);
      view.style.setProperty("--wrapped-cards-clearance", `${needsRow ? clearance : 0}px`);
    } else {
      footer.style.removeProperty("--wrapped-card-lyrics-width");
      view.style.removeProperty("--wrapped-cards-clearance");
    }
  };

  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; update(); });
  };
  const resize = new ResizeObserver(schedule);
  for (const element of [view, footer, panel, panelContent, story, words, cards, ...(words?.children ?? [])]) {
    if (element) resize.observe(element, { box: "border-box" });
  }
  story?.addEventListener("scroll", schedule);
  words?.addEventListener("scroll", schedule);
  cards?.addEventListener("scroll", schedule);
  cards?.addEventListener("animationend", schedule);
  update();
  return () => {
    resize.disconnect();
    cancelAnimationFrame(frame);
    story?.removeEventListener("scroll", schedule);
    words?.removeEventListener("scroll", schedule);
    cards?.removeEventListener("scroll", schedule);
    cards?.removeEventListener("animationend", schedule);
    words?.style.removeProperty("--wrapped-words-lift");
    footer.style.removeProperty("--wrapped-card-lyrics-width");
    view.style.removeProperty("--wrapped-lyrics-clearance");
    view.style.removeProperty("--wrapped-cards-clearance");
  };
}
