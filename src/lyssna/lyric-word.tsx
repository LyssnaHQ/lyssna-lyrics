import { joinText } from "./word-groups";
import { splitGraphemes } from "../segmentation";
import type { CSSProperties } from "react";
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
      joinText(group).trim(),
    );
  return { start, end, ripple };
}

const noLetters: readonly string[] = [];

export function animatedLetters(word: AnimatedWord, text: string, appleTiming?: ReturnType<typeof appleWordTiming>) {
  const animate = appleTiming ? appleTiming.ripple : isEmphasis(word, text);
  // Keep Hangul jamo and combining marks in the same span as their base.
  return animate ? splitGraphemes(text) : noLetters;
}

/** Shared static text; LyricAnimator drives its syllables and held letters. */
export function renderLyricWord(
  words: AnimatedWord[],
  key: number,
  voiceRgbs?: readonly string[],
  appleTiming?: ReturnType<typeof appleWordTiming>,
  offset = 0,
  total = words.length,
) {
  const whitespace = words[0]?.text.match(/^\s+/u)?.[0] ?? "";
  const trailing = /\s$/u.test(words.at(-1)?.text ?? "");
  let joinedScript = false;
  const syllables = words.map((word, part) => {
    joinedScript ||= /\p{Script=Arabic}/u.test(word.text);
    const content = part === 0 ? word.text.slice(whitespace.length) : word.text;
    const text = part === words.length - 1 ? content.trimEnd() : content;
    const voiceRgb = wordVoiceRgb(word, voiceRgbs);
    const letters = animatedLetters(word, text, appleTiming);
    // Split syllables scale away from their joints so no seam opens.
    const at = offset + part;
    const joined = total === 1 ? "" : at === 0 ? "joined-start"
      : at === total - 1 ? "joined-end" : "joined-middle";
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
  });
  return (
    <span className="lyric-word-group" key={key}>
      {whitespace}
      <span className="lyric-word"
        data-joined-script={joinedScript ? "" : undefined}
        data-word-start={appleTiming?.ripple ? appleTiming.start : undefined}
        data-word-end={appleTiming?.ripple ? appleTiming.end : undefined}>
        {syllables}
      </span>
      {trailing ? " " : null}
    </span>
  );
}
