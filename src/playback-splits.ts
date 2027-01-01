import type { Lyrics, Word } from "./lyssna/types";
import { cutAt, fitSplitToTiming, recutSplit, refineBeats, suggestSplit } from "./creator/ttml-syllables";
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

// Reuse suggestions across repeated choruses, but fit each occurrence to its own timing.
export function splitPlaybackWords(lyrics: Lyrics): Lyrics {
  const minimum = syllableGuide().min_split_ms;
  type Suggestion = { cuts: number[]; parts?: string[] };
  const cache = new Map<string, Suggestion>();

  function suggest(text: string): Suggestion {
    let found = cache.get(text);
    if (!found) {
      found = { cuts: suggestSplit(text) };
      cache.set(text, found);
    }
    return found;
  }

  function splitSingle(word: Word) {
    const { start_ms: start, end_ms: end } = word;
    if (!(end - start >= minimum) || word.romanization) return;
    const text = word.text.trim();
    const saved = suggest(text);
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
    const text = raw.trim();
    if (/\s/u.test(text)) return;
    const { cuts } = suggest(text);
    if (cuts.length < limit - first - 1) return;
    const group = words.slice(first, limit);
    const current = group.map(part => part.text.trim());
    if (current.some(part => !part)) return;
    const beats = cuts.length >= group.length
      ? refineBeats(current, cuts, group.map(part => ({ start: part.start_ms, end: part.end_ms })))
      : undefined;
    if (beats) {
      const output: Word[] = [];
      for (let i = 0; i < group.length; i++) divide(group[i], beats[i], current[i], output);
      return output;
    }

    const parts = recutSplit(current, cuts);
    if (parts === current) return;
    return group.map((part, i) => ({ ...part, text: part.text.replace(/\S+/u, () => parts[i]) }));
  }

  // Never look up individual beats of a word missing from the dictionary.
  function splitWords(words: Word[]) {
    let output: Word[] | undefined;
    for (let first = 0, end; first < words.length; first = end) {
      end = first + 1;
      while (end < words.length && joinedWords(words[end - 1], words[end])) end++;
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
    const words = splitWords(line.words);
    if (!words) continue;
    lines ??= lyrics.lines.slice();
    lines[i] = { ...line, words };
  }
  return lines ? { ...lyrics, lines, syllable_splits: !lyrics.estimated_words } : lyrics;
}
