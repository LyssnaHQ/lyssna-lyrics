import { collapseWhitespace } from "../whitespace";
import { formatTime, lineSpan } from "./line-timing";
import type { CreatorLine } from "./ttml-creator-model";

export const reviewQuoteType = "application/x-lyssna-review-quote";
export type ReviewQuote = { text: string; startsMs: (number | undefined)[] };
type QuoteWord = { text: string; prefix: string; startMs?: number };

const comparableText = (text: string) => collapseWhitespace(text).normalize("NFC");

export function matchingReviewLines<T>(lines: readonly T[], line: T, textOf: (line: T) => string) {
  const text = textOf(line);
  const normalized = comparableText(text);
  return lines.filter(candidate => {
    if (candidate === line) return true;
    const other = textOf(candidate);
    return text === other || comparableText(other) === normalized;
  });
}

export function matchingWordQuote<T>(lines: readonly T[], line: T,
  wordOf: (line: T) => QuoteWord | undefined): ReviewQuote | undefined {
  const word = wordOf(line);
  if (!word) return;
  // Include the prefix so repeated words resolve to the selected occurrence.
  const same = (a: string, b: string) => a === b || comparableText(a) === comparableText(b);
  const startsMs = lines.map(candidate => {
    if (candidate === line) return word.startMs;
    const match = wordOf(candidate);
    return match && same(match.text, word.text) && same(match.prefix, word.prefix)
      ? match.startMs : undefined;
  });
  return { text: word.text, startsMs };
}

export function creatorWordQuote(lines: CreatorLine[], line: CreatorLine, unit: number) {
  let index = 0;
  for (let i = 1; i <= unit; i++) if (!line.units[i].joined) index++;

  return matchingWordQuote(lines, line, candidate => {
    let prefix = "";
    let text = "";
    let startMs: number | undefined;
    let word = -1;
    for (const part of candidate.units) {
      if (word < 0 || !part.joined) {
        if (++word > index) break;
        if (word && word < index) prefix += " ";
      }
      if (word < index) prefix += part.text;
      else {
        text += part.text;
        startMs ??= part.start;
      }
    }
    if (word < index) return;
    return { prefix, text, startMs: startMs ?? lineSpan(candidate)?.start };
  });
}

export function formatReviewQuote({ text, startsMs }: ReviewQuote) {
  const times = [...new Set(startsMs.filter((time): time is number => time !== undefined && Number.isFinite(time)))];
  const stamps = times.sort((a, b) => a - b).map(formatTime).join(", ");
  return `${stamps ? `${stamps} ` : ""}"${collapseWhitespace(text)}"`;
}
