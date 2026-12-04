import { useLayoutEffect, useRef, type MouseEvent } from "react";
import { wordGroups } from "../lyssna/lyric-motion";
import type { Line, Lyrics } from "../lyssna/types";
import { matchingReviewLines, matchingWordQuote, type ReviewQuote, type ReviewQuoteWord } from "./review-quotes";

export type ReviewQuoteTarget = {
  x: number;
  y: number;
  line: ReviewQuote;
  word?: ReviewQuote;
};

const wordSelector = ".lyric-main :is(.lyric-word-group, .highlighter-word, .review-plain-word), .gravity-word";

function previewWords(line: Line, synced: boolean, groups = wordGroups(line.words)): ReviewQuoteWord[] {
  if (groups.length) return groups.map(parts => ({
    text: parts.map(part => part.text).join("").trim(),
    startMs: synced ? parts[0].start_ms : undefined,
  }));
  return line.text.trim().split(/\s+/u).map(text => ({
    text, startMs: synced ? line.start_ms : undefined,
  }));
}

export function reviewQuoteTarget(event: MouseEvent<HTMLElement>, lyrics: Lyrics): ReviewQuoteTarget | undefined {
  if (!(event.target instanceof Element)) return;
  const row = event.target.closest<HTMLElement>(".lyric-line[data-review-line], .gravity-line[data-line]");
  if (!row) return;
  const lyric = lyrics.lines[Number(row.dataset.reviewLine ?? row.dataset.line)];
  if (!lyric?.text.trim()) return;
  const matches = matchingReviewLines(lyrics.lines, lyric, line => line.text);
  const line = { text: lyric.text, startsMs: lyrics.synced ? matches.map(match => match.start_ms) : [] };
  const wordElement = event.target.closest(wordSelector) ?? Array.from(row.querySelectorAll(wordSelector)).find(word =>
    Array.from(word.getClientRects()).some(rect =>
      event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom));
  const wordText = wordElement?.textContent?.trim();
  const firstSyllable = wordElement?.querySelector<HTMLElement>(".lyric-syllable[data-start]");
  const start = Number(firstSyllable?.dataset.start);
  const firstText = firstSyllable?.textContent?.trim();
  let word: ReviewQuote | undefined;
  if (wordElement && wordText) {
    const groups = wordGroups(lyric.words);
    const index = groups.length
      ? groups.findIndex(parts => parts.some(part => part.start_ms === start && part.text.trim() === firstText))
      : Array.from(row.querySelectorAll(wordSelector)).indexOf(wordElement);
    word = matchingWordQuote(matches, previewWords(lyric, lyrics.synced, groups), index,
      match => previewWords(match, lyrics.synced)) ?? {
      text: wordText,
      startsMs: lyrics.synced ? [Number.isFinite(start) && groups.length ? start : lyric.start_ms] : [],
    };
  }
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY, line, word };
  const { left, bottom } = (wordElement ?? row).getBoundingClientRect();
  return { x: left, y: bottom, line, word };
}

export function ReviewQuoteMenu({ target, view, close, onQuote }: {
  target: ReviewQuoteTarget;
  view: Window;
  close(): void;
  onQuote(quote: ReviewQuote): void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    if (!element.matches(":popover-open")) element.showPopover();
    element.style.left = `${Math.max(8, Math.min(target.x, view.innerWidth - element.offsetWidth - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(target.y, view.innerHeight - element.offsetHeight - 8))}px`;
    element.querySelector("button")?.focus({ preventScroll: true });
  }, [target, view]);
  const choose = (quote: ReviewQuote) => {
    menu.current?.hidePopover();
    close();
    onQuote(quote);
  };
  return (
    <div ref={menu} className="lyssna-quick-popover lyssna-quick-source-list lyssna-review-quote-menu"
      popover="auto" role="group" aria-label="Review feedback"
      onToggle={(event) => {
        if (event.newState === "closed" && !menu.current?.matches(":popover-open")) close();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        menu.current?.hidePopover();
      }}>
      <button type="button" className="lyssna-quick-choice" onClick={() => choose(target.line)}>Comment on line...</button>
      <button type="button" className="lyssna-quick-choice" disabled={!target.word}
        onClick={() => { if (target.word) choose(target.word); }}>Comment on word...</button>
    </div>
  );
}
