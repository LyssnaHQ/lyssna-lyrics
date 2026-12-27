import type { Lyrics, Word } from "./lyssna/types";
import {
  correctIng, correctedSplit, cutAt, fitSplitToTiming, readLearnedSplits, recutSplit, refineBeats, splitSuggestion,
  type SplitSuggestion,
} from "./creator/ttml-syllables";
import { syllableGuide } from "./creator/syllable-guide";
import { joinedWords } from "./lyssna/word-groups";

// Leave shared splits untouched. Whitespace and timing belong to this occurrence.
function divide(word: Word, parts: string[], text: string, output: Word[]) {
  const { start_ms: start, end_ms: end } = word;
  const offset = text === word.text ? 0 : word.text.indexOf(text);
  let from = start;
  for (let i = 0; i <= parts.length; i++) {
    const boundary = start + Math.round((end - start) * i / parts.length);
    if (i > 0) {
      let part = parts[i - 1];
      if (i === 1 && offset) part = word.text.slice(0, offset) + part;
      if (i === parts.length) part += word.text.slice(offset + text.length);
      output.push({ ...word, text: part, start_ms: from, end_ms: boundary });
    }
    from = boundary;
  }
}

// Keep the original beat count and adjust only the text or the suffix boundary.
function adjustGroup(group: Word[], text: string, current: string[], corrected: string[] | undefined, cuts: number[]) {
  if (!/^[\p{P}\p{S}]*[a-z]+(?:['’][a-z]+)*[\p{P}\p{S}]*$/iu.test(text)) return;
  const replace = (part: Word, value: string) => part.text.replace(/\S+/u, () => value);
  if (!corrected) {
    const prev = group.at(-2)!, last = group.at(-1)!;
    const suffix = current.at(-1)!;
    const fix = correctIng({ text: current.at(-2)!, start: prev.start_ms, end: prev.end_ms },
      { text: suffix, start: last.start_ms });
    if (fix) return [...group.slice(0, -2),
      { ...prev, text: replace(prev, fix.stem), end_ms: prev.end_ms - fix.shift },
      { ...last, text: replace(last, fix.consonant + suffix), start_ms: last.start_ms - fix.shift }];
  }
  const parts = corrected ?? recutSplit(current, cuts);
  if (parts === current || parts.length !== group.length) return;
  return group.map((part, i) => ({ ...part, text: replace(part, parts[i]) }));
}

// Reuse suggestions across repeated choruses, but fit each occurrence to its own timing.
export function splitPlaybackWords(lyrics: Lyrics): Lyrics {
  const minimum = syllableGuide().min_split_ms;
  const learned = readLearnedSplits();
  type Group = { current: string[]; corrected?: string[]; beats?: string[][] };
  type Suggestion = SplitSuggestion & { parts?: string[]; group?: Group };
  const cache = new Map<string, Suggestion>();

  function suggest(text: string): Suggestion {
    const saved = splitSuggestion(text, learned);
    cache.set(text, saved);
    return saved;
  }

  function splitSingle(word: Word) {
    const { start_ms: start, end_ms: end } = word;
    if (!(end - start >= minimum) || word.romanization) return;
    const text = word.text.trim();
    if (!/[a-z]/i.test(text)) return;
    const saved = cache.get(text) ?? suggest(text);
    if (!saved.cuts.length) return;
    const cuts = fitSplitToTiming(text, saved.cuts, { start, end });
    if (!cuts.length) return;
    const parts = cuts === saved.cuts ? (saved.parts ??= cutAt(text, cuts)) : cutAt(text, cuts);
    if (parts.length > 1) return { text, parts };
  }

  function splitGroup(words: Word[], first: number, limit: number): Word[] | undefined {
    const word = words[first];
    const end = words[limit - 1].end_ms;
    if (!(end - word.start_ms >= minimum)) return;
    let raw = "";
    for (let i = first; i < limit; i++) {
      const part = words[i];
      if (part.romanization || part.sung_by !== word.sung_by || part.end_ms < part.start_ms ||
        (i > first && part.start_ms !== words[i - 1].end_ms)) return;
      raw += part.text;
    }
    if (!/[a-z]/i.test(raw)) return;
    const text = raw.trim();
    const group = words.slice(first, limit);
    const cached = cache.get(text);
    const saved = cached ?? suggest(text);
    const { cuts } = saved;
    // Keep the last grouping only for repeated words. Finer splits
    // depend on beat durations, which may change on every occurrence.
    const finer = cuts.length >= group.length;
    let current: string[], corrected: string[] | undefined, beats: string[][] | undefined;
    const match = saved.group;
    if (match && match.current.length === group.length &&
        match.current.every((part, i) => part === group[i].text.trim())) {
      ({ current, corrected, beats } = match);
    } else {
      current = group.map(part => part.text.trim());
      if (current.some(part => !part)) return;
      corrected = correctedSplit(current, learned, text);
      if (!finer && corrected?.length !== 1) beats = refineBeats(current, cuts, []);
      if (cached) saved.group = { current, corrected, beats };
    }
    if (corrected?.length === 1) return [{ ...word, text: raw, end_ms: end }];

    if (finer) beats = refineBeats(current, cuts, group.map(part => ({ start: part.start_ms, end: part.end_ms })));
    if (beats) {
      const output: Word[] = [];
      for (let i = 0; i < group.length; i++) divide(group[i], beats[i], current[i], output);
      return output;
    }

    // Fit new cuts inside each beat without overwriting custom splits.
    if (!saved.custom) {
      const refined = splitWords(group, false);
      if (refined) return refined;
    }

    return adjustGroup(group, text, current, corrected, cuts);
  }

  // Only materialize new lines after a word changes. When refining a group,
  // treat each beat as a separate word so its timing stays intact.
  function splitWords(words: Word[], groupBeats: boolean) {
    let output: Word[] | undefined;
    for (let first = 0, end; first < words.length; first = end) {
      end = first + 1;
      if (groupBeats) {
        while (end < words.length && joinedWords(words[end - 1], words[end])) end++;
      }
      if (end === first + 1) {
        const word = words[first];
        const split = splitSingle(word);
        if (split) divide(word, split.parts, split.text, output ??= words.slice(0, first));
        else output?.push(word);
        continue;
      }
      const parts = splitGroup(words, first, end);
      if (parts) {
        output ??= words.slice(0, first);
        for (const part of parts) output.push(part);
      } else if (output) {
        for (let i = first; i < end; i++) output.push(words[i]);
      }
    }
    return output;
  }

  let lines: Lyrics["lines"] | undefined;
  for (let i = 0; i < lyrics.lines.length; i++) {
    const line = lyrics.lines[i];
    if (!line.words.length || line.romanization_words?.length) continue;
    const words = splitWords(line.words, true);
    if (!words) continue;
    lines ??= lyrics.lines.slice();
    lines[i] = { ...line, words };
  }
  return lines ? { ...lyrics, lines, syllable_splits: !lyrics.estimated_words } : lyrics;
}
