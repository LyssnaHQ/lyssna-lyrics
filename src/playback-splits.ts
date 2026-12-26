import type { Lyrics, Word } from "./lyssna/types";
import { correctIng, correctedSplit, cutAt, fitSplitToTiming, learnedKey, readLearnedSplits, recutSplit, refineBeats, suggestSplit } from "./creator/ttml-syllables";
import { syllableGuide } from "./creator/syllable-guide";
import { joinedWords } from "./lyssna/word-groups";

// Leave shared splits untouched. Whitespace and timing belong to this occurrence.
function divide(word: Word, parts: string[], text: string): Word[] {
  const { start_ms: start, end_ms: end } = word;
  const offset = text === word.text ? 0 : word.text.indexOf(text);
  const output: Word[] = [];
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
  return output;
}

// Reuse suggestions across repeated choruses, but fit each occurrence to its own timing.
export function splitPlaybackWords(lyrics: Lyrics): Lyrics {
  const minimum = syllableGuide().min_split_ms;
  const learned = readLearnedSplits();
  const cache = new Map<string, { cuts: number[]; parts?: string[] }>();

  function suggestions(text: string) {
    if (!/[a-z]/i.test(text)) return;
    let saved = cache.get(text);
    if (!saved) {
      saved = { cuts: suggestSplit(text, learned) };
      cache.set(text, saved);
    }
    return saved;
  }

  function splitSingle(word: Word) {
    const { start_ms: start, end_ms: end } = word;
    if (!(end - start >= minimum) || word.romanization) return;
    const text = word.text.trim();
    const saved = suggestions(text);
    if (!saved?.cuts.length) return;
    const cuts = fitSplitToTiming(text, saved.cuts, { start, end });
    if (!cuts.length) return;
    const parts = cuts === saved.cuts ? (saved.parts ??= cutAt(text, cuts)) : cutAt(text, cuts);
    if (parts.length > 1) return divide(word, parts, text);
  }

  function splitGroup(group: Word[]): Word[] | undefined {
    const word = group[0];
    const end = group[group.length - 1].end_ms;
    if (!(end - word.start_ms >= minimum)) return;
    let raw = "";
    for (let i = 0; i < group.length; i++) {
      const part = group[i];
      if (part.romanization || part.sung_by !== word.sung_by || part.end_ms < part.start_ms ||
        (i > 0 && part.start_ms !== group[i - 1].end_ms)) return;
      raw += part.text;
    }
    const text = raw.trim();
    const cuts = suggestions(text)?.cuts;
    if (!cuts) return;
    const current = group.map(part => part.text.trim());
    if (current.some(part => !part)) return;
    const corrected = correctedSplit(current, learned, text);
    if (corrected?.length === 1) return [{ ...word, text: raw, end_ms: end }];

    const timing = cuts.length < group.length ? [] : group.map(part => ({ start: part.start_ms, end: part.end_ms }));
    const beats = refineBeats(current, cuts, timing);
    if (beats) return group.flatMap((part, i) => divide(part, beats[i], current[i]));

    // Fit new cuts inside each beat without overwriting custom splits.
    if (!Array.isArray(learned[learnedKey(text)])) {
      const refined = splitWords(group, false);
      if (refined) return refined;
    }

    if (!/^[\p{P}\p{S}]*[a-z]+(?:['’][a-z]+)*[\p{P}\p{S}]*$/iu.test(text)) return;
    const replace = (part: Word, value: string) => part.text.replace(/\S+/u, () => value);
    if (!corrected) {
      const prev = group.at(-2)!, last = group.at(-1)!;
      const fix = correctIng({ text: prev.text.trim(), start: prev.start_ms, end: prev.end_ms },
        { text: last.text.trim(), start: last.start_ms });
      if (fix) return [...group.slice(0, -2),
        { ...prev, text: replace(prev, fix.stem), end_ms: prev.end_ms - fix.shift },
        { ...last, text: replace(last, fix.consonant + last.text.trim()), start_ms: last.start_ms - fix.shift }];
    }
    const parts = corrected ?? recutSplit(current, cuts);
    if (parts === current || parts.length !== group.length) return;
    return group.map((part, i) => ({ ...part, text: replace(part, parts[i]) }));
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
      const parts = end === first + 1 ? splitSingle(words[first]) : splitGroup(words.slice(first, end));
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
