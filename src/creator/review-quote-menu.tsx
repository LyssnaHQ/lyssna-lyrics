import { showContextMenu, popoverClosed } from "../anchored-popover";
import { stopPropagation } from "../listen";
import { useLayoutEffect, useRef, type MouseEvent } from "react";
import { Scissors, ClipboardCopy, Copy, MessageSquare, MessageSquareText } from "lucide-react";
import { splitTarget, type SplitTarget } from "./lyric-split-dialog";
import { dictionaryModerator } from "./shared-dictionary";
import { joinText, wordGroups } from "../lyssna/word-groups";
import type { Line, Lyrics } from "../lyssna/types";
import { matchingReviewLines, matchingWordQuote, type ReviewQuote } from "./review-quotes";

export type ReviewQuoteTarget = {
  x: number;
  y: number;
  line: ReviewQuote;
  word?: ReviewQuote;
};

const wordSelector = ".lyric-main :is(.lyric-word-group, .highlighter-word, .review-plain-word), .gravity-word";

function previewWord(line: Line, synced: boolean, index: number, groups = wordGroups(line.words)) {
  if (!groups.length) {
    const words = line.text.trim().split(/\s+/u);
    if (words[index] === undefined) return;
    return { text: words[index], prefix: words.slice(0, index).join(" "), startMs: synced ? line.start_ms : undefined };
  }
  if (!groups[index]) return;
  let prefix = "";
  for (let i = 0; i < index; i++) {
    if (i) prefix += " ";
    prefix += joinText(groups[i]).trim();
  }
  return {
    text: joinText(groups[index]).trim(),
    prefix,
    startMs: synced ? groups[index][0].start_ms : undefined,
  };
}

export function reviewQuoteTarget(event: MouseEvent<HTMLElement>, lyrics: Lyrics): ReviewQuoteTarget | undefined {
  if (!(event.target instanceof event.currentTarget.ownerDocument.defaultView!.Element)) return;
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
    word = matchingWordQuote(matches, lyric,
      match => previewWord(match, lyrics.synced, index, match === lyric ? groups : undefined)) ?? {
      text: wordText,
      startsMs: lyrics.synced ? [Number.isFinite(start) && groups.length ? start : lyric.start_ms] : [],
    };
  }
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY, line, word };
  const { left, bottom } = (wordElement ?? row).getBoundingClientRect();
  return { x: left, y: bottom, line, word };
}

export function ReviewQuoteMenu({ target, view, close, onQuote, onCopy, onSplit }: {
  target: ReviewQuoteTarget;
  view: Window;
  close(): void;
  onQuote?(quote: ReviewQuote): void;
  onSplit?(target: SplitTarget): void;
  onCopy(text: string): void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    showContextMenu(element, target, view);
  }, [target, view]);
  const copy = (quote: ReviewQuote) => onCopy(quote.text.trim());
  const split = onSplit && splitTarget(target.word?.text, dictionaryModerator());
  const actions = [
    { label: "Comment on line...", icon: MessageSquareText, quote: target.line, run: onQuote },
    { label: "Comment on word...", icon: MessageSquare, quote: target.word, run: onQuote },
    { label: "Copy line", icon: ClipboardCopy, quote: target.line, run: copy },
    { label: "Copy word", icon: Copy, quote: target.word, run: copy },
  ];
  return (
    <div ref={menu} className="lyssna-quick-popover lyssna-quick-source-list lyssna-review-quote-menu"
      popover="auto" role="group" aria-label="Lyric actions"
      onToggle={(event) => {
        if (popoverClosed(event, menu.current)) close();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        stopPropagation(event);
        menu.current?.hidePopover();
      }}>
      {actions.map(({ label, icon: Icon, quote, run }) => run && (
        <button key={label} type="button" className="lyssna-quick-choice" disabled={!quote}
          onClick={() => {
            if (!quote) return;
            menu.current?.hidePopover();
            close();
            run(quote);
          }}>
          <Icon size={15} aria-hidden="true" />{label}
        </button>
      ))}
      {split && onSplit && <button type="button" className="lyssna-quick-choice"
        onClick={() => {
          menu.current?.hidePopover();
          close();
          onSplit(split);
        }}>
        <Scissors size={15} aria-hidden="true" />
        {split.account ? "Edit dictionary split..." : "Suggest a split..."}
      </button>}
    </div>
  );
}
