// Timing engine from Lyssna Lyrics Legacy, revision c3e02aa. Authored by iPixelGalaxy.
import { estimateLineTiming, getEffectiveLineEnd, type LineTiming } from "./line-timing";
import type { AudioAnalysisData } from "./audio-boundaries";
import { collapseWhitespace } from "./whitespace";
import type { Line, Lyrics } from "./lyssna/types";
import { createWordSplitter } from "./word-segmentation";
import { bracketRanges, stripBracketCharacters } from "./lyric-brackets";
import { assignTransliteration, buildWords, capitalizeFirstGeneratedWord, distributeRanges,
  type TimedSyllable, type TimedVocal, type TimedGroup } from "./vocal-timing";
export { getCjkSegmentationLocale } from "./word-segmentation";

export type { AudioAnalysisData, TimeInterval } from "./audio-boundaries";

type Segment = {
  kind: "lead" | "background";
  text: string;
  phrase?: TimedVocal;
};

type SplitWords = ReturnType<typeof createWordSplitter>;

const SEGMENT_OPEN = /[([{]/;
const BRACKETED_SEGMENT_REGEX = /\[[^[\]]+\]|\([^()]+\)|\{[^{}]+\}/g;

function parseSegments(text: string | undefined): Segment[] {
  const normalized = collapseWhitespace(text);
  if (!normalized) return [];

  if (!SEGMENT_OPEN.test(normalized)) return [{ kind: "lead", text: normalized }];
  const segments: Segment[] = [];
  let start = 0;
  for (let match; (match = BRACKETED_SEGMENT_REGEX.exec(normalized));) {
    const lead = normalized.slice(start, match.index).trim();
    if (lead) segments.push({ kind: "lead", text: lead });
    const backing = match[0].slice(1, -1).trim();
    if (backing) segments.push({ kind: "background", text: backing });
    start = BRACKETED_SEGMENT_REGEX.lastIndex;
  }

  const tail = normalized.slice(start).trim();
  if (tail) segments.push({ kind: "lead", text: tail });
  return segments.length ? segments : [{ kind: "lead", text: normalized }];
}

/** Identify one backing phrase across timed rows without collapsing their timestamps. */
function multilineBackgroundSegments(lines: LineTiming[]) {
  if (!lines.some(line => /[（(]/.test(line.original.text))) return;
  const texts = lines.map(line => line.original.text ?? "");
  const lyrics = texts.join("\n");
  const ranges = bracketRanges(lyrics, true);
  if (!ranges.length) return;
  const segments = new Map<number, Segment[]>();

  let offset = 0;
  const starts = texts.map(text => {
    const start = offset;
    offset += text.length + 1;
    return start;
  });
  const ends = new Map<number, number>();
  let first = 0;
  for (const range of ranges) {
    if (lyrics[range.start] !== "(" && lyrics[range.start] !== "（") continue;
    while (first + 1 < starts.length && starts[first + 1] <= range.start) first++;
    let last = first;
    while (last + 1 < starts.length && starts[last + 1] < range.end) last++;
    // A cross-line backing phrase cannot span voices or sections.
    if (last === first) continue;
    const opposite = !!lines[first].original.opposite;
    let index = first;
    while (index < last) {
      const { original } = lines[index + 1];
      if (original.section || !!original.opposite !== opposite) break;
      index++;
    }
    if (index < last) continue;

    const phrase: TimedVocal = { start: 0, end: 0, syllables: [] };
    for (let index = first; index <= last; index++) {
      const text = texts[index];
      const from = Math.max(0, range.start - starts[index]);
      const to = Math.min(text.length, range.end - starts[index]);
      const suffix = text.slice(to).trim();
      const punctuation = index === last && /^[,.;:!?…，。！？、；：]+$/u.test(suffix) ? suffix : "";
      const parts = segments.get(index) ?? [];
      parts.push(...parseSegments(text.slice(ends.get(index) ?? 0, from)));
      const backing = stripBracketCharacters(text.slice(from, to));
      if (backing) parts.push({ kind: "background", text: backing + punctuation, phrase });
      segments.set(index, parts);
      ends.set(index, punctuation ? text.length : to);
    }
  }
  for (const [index, end] of ends) segments.get(index)!.push(...parseSegments(texts[index].slice(end)));
  return segments;
}

function withPhraseComma(text: string) {
  return /[,.;:!?…，。！？、；：]["'”’»]*$/u.test(text) ? text : `${text},`;
}

function lowercaseInitial(text: string) {
  return text.replace(/^./u, initial => initial.toLowerCase());
}

function getAlignedSegmentTexts(
  baseSegments: Segment[],
  transformedText: string | undefined
): string[] | null {
  if (!transformedText) return null;

  const transformedSegments = parseSegments(transformedText);
  if (transformedSegments.length !== baseSegments.length) {
    return null;
  }

  const isAligned = transformedSegments.every(
    (segment, index) => segment.kind === baseSegments[index]?.kind
  );

  if (!isAligned) return null;

  return transformedSegments.map((segment) => segment.text);
}

function vocalLine(
  line: LineTiming,
  start: number,
  end: number,
  words: TimedSyllable[],
  background?: TimedVocal[],
): TimedGroup {
  const vocal: TimedGroup = {
    opposite: line.original.opposite ?? false,
    lead: {
      start,
      end,
      syllables: words,
      translation: line.original.translation || undefined,
      original: line.original,
    },
  };
  if (background?.length) vocal.background = background;
  return vocal;
}

function isBackgroundOnlySegments(segments: Segment[]): boolean {
  return segments.length > 0 && segments.every((segment) => segment.kind === "background");
}

function getSafeLineStartTime(line: LineTiming | undefined): number | null {
  if (!line || !Number.isFinite(line.start)) return null;
  return line.start;
}

function getSafeLineEndTime(line: LineTiming | undefined): number | null {
  if (!line || !Number.isFinite(line.end)) return null;
  return line.end;
}

function hasMeaningfulGap(
  previousLine: LineTiming | undefined,
  currentLine: LineTiming,
  nextLine: LineTiming | undefined
): boolean {
  const currentStart = getSafeLineStartTime(currentLine);
  const currentEnd = getSafeLineEndTime(currentLine);
  const previousEnd = getSafeLineEndTime(previousLine);
  const nextStart = getSafeLineStartTime(nextLine);

  if (
    previousEnd !== null &&
    currentStart !== null &&
    currentStart - previousEnd > 0.35
  ) {
    return true;
  }

  if (
    currentEnd !== null &&
    nextStart !== null &&
    nextStart - currentEnd > 0.35
  ) {
    return true;
  }

  return false;
}

function shouldKeepBackgroundOnlyLineAsLead(
  lines: LineTiming[],
  index: number,
  segments: Segment[]
): boolean {
  if (!isBackgroundOnlySegments(segments)) {
    return false;
  }

  const previous = lines[index - 1];
  const next = lines[index + 1];
  return hasMeaningfulGap(previous, lines[index], next) ||
    isBackgroundOnlySegments(parseSegments(previous?.original.text)) ||
    isBackgroundOnlySegments(parseSegments(next?.original.text));
}

function joinGeneratedWords(words: TimedSyllable[]): string {
  return words.reduce((joinedText, word, index) => {
    if (index === 0) return word.text;
    return word.isPartOfWord ? `${joinedText}${word.text}` : `${joinedText} ${word.text}`;
  }, "");
}

function convertLines(sourceLines: LineTiming[], split: SplitWords, analysis?: AudioAnalysisData) {
  const multiline = multilineBackgroundSegments(sourceLines);
  const convertedContent: TimedGroup[] = [];

  for (let lineIndex = 0; lineIndex < sourceLines.length; lineIndex += 1) {
    const line = sourceLines[lineIndex];
    if (!line.original.text?.trim()) {
      continue;
    }

    const lineStart = Number.isFinite(line.start) ? line.start : 0;
    const baseSegments = multiline?.get(lineIndex) ?? parseSegments(line.original.text);
    if (!baseSegments.length) continue;
    const singleLead = baseSegments.length === 1 && baseSegments[0].kind === "lead";
    const hasBackgroundSegments = !singleLead && baseSegments.some(segment => segment.kind === "background");
    const lineEnd = getEffectiveLineEnd(
      sourceLines,
      lineIndex,
      lineStart,
      split,
      hasBackgroundSegments,
      analysis ?? undefined
    );

    // Single leads need no backing track, subranges or merged word list.
    if (singleLead) {
      const text = line.original.romanization;
      const reading = text && SEGMENT_OPEN.test(text) ? getAlignedSegmentTexts(baseSegments, text)?.[0] ?? text : text;
      const words = buildWords(split(baseSegments[0].text), lineStart, lineEnd, reading);
      if (words.length) convertedContent.push(vocalLine(line, lineStart, lineEnd, words));
      continue;
    }

    const hasMultilinePhrase = baseSegments.some(segment => segment.phrase);
    const wholeLineIsBacking = baseSegments.length === 1 && hasMultilinePhrase;
    const romanizedSegments = wholeLineIsBacking ? [stripBracketCharacters(line.original.romanization)]
      : getAlignedSegmentTexts(baseSegments, line.original.romanization);

    const leadWords: TimedSyllable[] = [];
    const background: TimedVocal[] = [];

    distributeRanges(baseSegments, lineStart, lineEnd, (segment, index, start, end) => {
      const generatedWords = buildWords(split(segment.text), start, end, romanizedSegments?.[index]);
      if (!generatedWords.length) return;

      if (segment.kind === "background") {
        if (segment.phrase) {
          const phrase = segment.phrase;
          const previous = phrase.syllables.at(-1);
          if (previous) {
            previous.text = withPhraseComma(previous.text);
            if (previous.romanization) previous.romanization = withPhraseComma(previous.romanization);
            previous.isPartOfWord = false;
            const first = generatedWords[0];
            first.text = lowercaseInitial(first.text);
            if (first.romanization) first.romanization = lowercaseInitial(first.romanization);
          } else {
            capitalizeFirstGeneratedWord(generatedWords);
            phrase.start = start;
            background.push(phrase);
          }
          phrase.end = Math.max(phrase.end, end);
          phrase.syllables.push(...generatedWords);
          const translation = wholeLineIsBacking && stripBracketCharacters(line.original.translation);
          if (translation) phrase.translation = phrase.translation
            ? `${withPhraseComma(phrase.translation)} ${lowercaseInitial(translation)}` : translation;
          return;
        }
        capitalizeFirstGeneratedWord(generatedWords);
        background.push({
          start,
          end,
          syllables: generatedWords,
        });
        return;
      }

      leadWords.push(...generatedWords);
    });

    if (leadWords.length) {
      if (!romanizedSegments) assignTransliteration(leadWords, line.original.romanization);
      convertedContent.push(vocalLine(line, lineStart, lineEnd, leadWords, background));
      continue;
    }

    if (!background.length) continue;
    const standalone = !hasMultilinePhrase && shouldKeepBackgroundOnlyLineAsLead(sourceLines, lineIndex, baseSegments);
    if (!standalone) {
      background[0].original = line.original;
      const previous = convertedContent.at(-1);
      if (previous && (previous.opposite ?? false) === (line.original.opposite ?? false)) {
        if (!hasMultilinePhrase) background[0].translation = line.original.translation || undefined;
        if (previous.background) {
          for (const part of background) previous.background.push(part);
        } else previous.background = background;
        continue;
      }

      if (hasMultilinePhrase) {
        for (const vocal of background) convertedContent.push({
          opposite: line.original.opposite, backgroundOnly: true, lead: vocal,
        });
        continue;
      }
    }

    // A standalone backing line, or one without a matching previous
    // lead, becomes a lead with its own word timings.
    const text = background.map(entry => joinGeneratedWords(entry.syllables)).join(" ");
    const end = Number.isFinite(lineEnd) ? Math.max(lineStart, lineEnd) : lineStart;
    const reading = romanizedSegments?.join(" ") ?? (standalone ? undefined : line.original.romanization);
    const words = buildWords(split(text), lineStart, end, reading);
    if (words.length) convertedContent.push(vocalLine(line, lineStart, end, words));
  }

  return convertedContent.length ? convertedContent : undefined;
}

export function estimateWordTiming(lyrics: Lyrics, durationMs: number, analysis?: AudioAnalysisData) {
  const split = createWordSplitter();
  const timed = lyrics.synced
    ? lyrics.lines.map(original => ({ original, start: original.start_ms / 1_000, end: original.end_ms / 1_000 }))
    : estimateLineTiming(lyrics.lines, split, analysis, durationMs / 1_000);
  if (timed) return convertLines(timed, split, analysis);
}
