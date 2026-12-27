import { vocalEnd } from "./lyric-motion";
import { lineText } from "./translation";
import type { Line, Word } from "./types";
import { joinedWords, joinText } from "./word-groups";

let segmenter: Intl.Segmenter | undefined;

function translationTokens(text: string) {
  // The display text is trimmed. Keep the space with the word after it.
  if (/^[a-z0-9]+[.,?!]*(?: [a-z0-9]+[.,?!]*)*$/i.test(text)) return text.match(/ ?\S+/g)!;
  const tokens: string[] = [];
  let prefix = "";
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "word" });
  for (const { segment, isWordLike } of segmenter.segment(text)) {
    if (isWordLike) {
      tokens.push(prefix + segment);
      prefix = "";
    } else if (prefix || !tokens.length || /^\s/u.test(segment)) prefix += segment;
    else tokens[tokens.length - 1] += segment;
  }
  if (tokens.length) tokens[tokens.length - 1] += prefix;
  return tokens;
}

// Prefer whole source words when the counts agree, otherwise time against syllables.
function translationSpans(source: Word[], count: number) {
  if (source.length <= count) return source;
  const groups: Pick<Word, "start_ms" | "end_ms">[] = [];
  for (let i = 0; i < source.length;) {
    const first = source[i++];
    let end_ms = first.end_ms;
    while (i < source.length && joinedWords(source[i - 1], source[i])) {
      end_ms = Math.max(end_ms, source[i++].end_ms);
    }
    groups.push({ start_ms: first.start_ms, end_ms });
  }
  return groups.length === count ? groups : source;
}

export function translatedWords(text: string, original: Line, segments: Map<string, string[]>): Word[] {
  const authored = original.translation_words;
  if (authored?.some(word => word.end_ms > word.start_ms) &&
      lineText(joinText(authored)) === lineText(text)) return authored;
  const source: Word[] = [];
  let ordered = true;
  for (const word of original.words) {
    if (word.end_ms > word.start_ms) {
      if (source.length && word.start_ms < source[source.length - 1].start_ms) ordered = false;
      source.push(word);
    }
  }
  if (!source.length) return [];

  // Repeated lyrics can share segmentation, but each line has its own timing.
  let tokens = segments.get(text);
  if (!tokens) {
    tokens = translationTokens(text);
    segments.set(text, tokens);
  }
  if (!tokens.length) return [];

  const timeline = translationSpans(source, tokens.length);
  if (!ordered) timeline.sort((a, b) => a.start_ms - b.start_ms);
  const end = vocalEnd(original);

  // Interpolate between real timed spans. A boundary between words keeps the gap in the source.
  const timeAt = (index: number, ending: boolean) => {
    const point = index * timeline.length / tokens.length;
    const slot = ending ? Math.ceil(point) - 1 : Math.floor(point);
    const word = timeline[slot];
    const limit = Math.min(word.end_ms, timeline[slot + 1]?.start_ms ?? end);
    return Math.round(word.start_ms + Math.max(0, limit - word.start_ms) * (point - slot));
  };
  return tokens.map((text, index) => ({
    text,
    start_ms: timeAt(index, false),
    end_ms: index + 1 === tokens.length ? end : timeAt(index + 1, true),
    estimated: true,
  }));
}
