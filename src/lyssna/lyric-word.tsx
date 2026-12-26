import { segmentGraphemes } from "../segmentation";
import { memo, type CSSProperties } from "react";
import { isEmphasis, type AnimatedWord } from "./lyric-motion";
import { singerInkWeight, wordVoiceRgb } from "./voice-colors";

export function appleWordTiming(group: AnimatedWord[]) {
  let start = Infinity;
  let end = -Infinity;
  let estimated = false;
  for (const word of group) {
    start = Math.min(start, word.start_ms);
    end = Math.max(end, word.end_ms);
    if (word.estimated) estimated = true;
  }
  // Keep scripts with contextual shaping in a single text run.
  const ripple = end - start >= 1000 && !estimated &&
    /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{M}\p{N}\p{P}]{3,32}$/u.test(
      (group.length === 1 ? group[0].text : group.map(word => word.text).join("")).trim(),
    );
  return { start, end, ripple };
}

const noLetters: readonly string[] = [];

export function animatedLetters(word: AnimatedWord, text: string, appleTiming?: ReturnType<typeof appleWordTiming>) {
  if (appleTiming?.ripple) {
    if (/^[a-zA-Z0-9]+$/.test(text)) return text.split("");
    return Array.from(segmentGraphemes(text), ({ segment }) => segment);
  }
  return !appleTiming && isEmphasis(word, text) ? Array.from(text) : noLetters;
}

/** Shared static text; LyricAnimator drives its syllables and held letters. */
export const LyricWord = memo(function LyricWord({
  words,
  offset = 0,
  total = words.length,
  appleTiming,
  voiceRgbs,
}: {
  words: AnimatedWord[];
  /** Where these syllables sit in a word split over several boxes. */
  offset?: number;
  total?: number;
  appleTiming?: { start: number; end: number; ripple: boolean };
  voiceRgbs?: readonly string[];
}) {
  const whitespace = words[0]?.text.match(/^\s+/u)?.[0] ?? "";
  const trailing = /\s$/u.test(words.at(-1)?.text ?? "");
  const joinedScript = words.some(word => /\p{Script=Arabic}/u.test(word.text));
  return (
    <span className="lyric-word-group">
      {whitespace}
      <span className="lyric-word"
        data-joined-script={joinedScript ? "" : undefined}
        data-word-start={appleTiming?.ripple ? appleTiming.start : undefined}
        data-word-end={appleTiming?.ripple ? appleTiming.end : undefined}>
        {words.map((word, part) => {
          const content =
            part === 0 ? word.text.slice(whitespace.length) : word.text;
          const text = part === words.length - 1 ? content.trimEnd() : content;
          const voiceRgb = wordVoiceRgb(word, voiceRgbs);
          const letters = animatedLetters(word, text, appleTiming);
          // Split syllables scale away from their joints so no seam opens.
          const at = offset + part;
          const joined =
            total === 1
              ? ""
              : at === 0
                ? "joined-start"
                : at === total - 1
                  ? "joined-end"
                  : "joined-middle";
          return (
            <span
              key={part}
              className={`lyric-syllable ${letters.length ? "emphasis" : ""} ${joined}`}
              data-start={word.start_ms}
              data-end={word.end_ms}
              style={voiceRgb ? {
                "--voice-rgb": voiceRgb,
                "--voice-ink-weight": singerInkWeight(voiceRgb),
              } as CSSProperties : undefined}
              data-letter-offset={word.letterOffset}
              data-letter-count={word.letterCount}
            >
              {letters.length ? (
                letters.map((letter, index) => (
                  <span key={index} className="lyric-letter">
                    <span className="lyric-paint">{letter}</span>
                  </span>
                ))
              ) : (
                <span className="lyric-paint">{text}</span>
              )}
            </span>
          );
        })}
      </span>
      {trailing ? " " : null}
    </span>
  );
});
