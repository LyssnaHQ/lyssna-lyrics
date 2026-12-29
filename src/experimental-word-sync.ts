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

// A closing parenthesis before the next opener completes a local
// backing phrase. Only an unclosed or nested one can span more rows.
const POSSIBLE_MULTILINE = /（|\((?![^()[{（【]*\))/;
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
  if (!lines.some(line => POSSIBLE_MULTILINE.test(line.original.text))) return;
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

  const texts: string[] = [];
  for (let i = 0; i < transformedSegments.length; i++) {
    const segment = transformedSegments[i];
    if (segment.kind !== baseSegments[i].kind) return null;
    texts.push(segment.text);
  }
  return texts;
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

function onlyBacking(line: LineTiming | undefined) {
  const text = line?.original.text;
  return !!text && SEGMENT_OPEN.test(text) && parseSegments(text).every(segment => segment.kind === "background");
}

function hasMeaningfulGap(before: LineTiming | undefined, after: LineTiming | undefined): boolean {
  return !!before && !!after && Number.isFinite(before.end) && Number.isFinite(after.start) &&
    after.start - before.end > 0.35;
}

function appendBackingPhrase(
  phrase: TimedVocal,
  words: TimedSyllable[],
  start: number,
  end: number,
  background: TimedVocal[],
  translation?: string,
) {
  const previous = phrase.syllables.at(-1);
  if (previous) {
    previous.text = withPhraseComma(previous.text);
    if (previous.romanization) previous.romanization = withPhraseComma(previous.romanization);
    previous.isPartOfWord = false;
    const first = words[0];
    first.text = lowercaseInitial(first.text);
    if (first.romanization) first.romanization = lowercaseInitial(first.romanization);
  } else {
    capitalizeFirstGeneratedWord(words);
    phrase.start = start;
    background.push(phrase);
  }
  phrase.end = Math.max(phrase.end, end);
  phrase.syllables.push(...words);
  if (translation) phrase.translation = phrase.translation
    ? `${withPhraseComma(phrase.translation)} ${lowercaseInitial(translation)}` : translation;
}

function joinBackingVocals(background: TimedVocal[]) {
  let text = "";
  for (const { syllables } of background) {
    for (let i = 0; i < syllables.length; i++) {
      const word = syllables[i];
      if (text && (!i || !word.isPartOfWord)) text += " ";
      text += word.text;
    }
  }
  return text;
}

function convertLines(sourceLines: LineTiming[], split: SplitWords, analysis?: AudioAnalysisData) {
  const multiline = multilineBackgroundSegments(sourceLines);
  const convertedContent: TimedGroup[] = [];
  let rowAfterBacking: number | undefined;

  for (let lineIndex = 0; lineIndex < sourceLines.length; lineIndex += 1) {
    const line = sourceLines[lineIndex];
    const { text, romanization, opposite, translation } = line.original;
    if (!text?.trim()) continue;
    const lineStart = Number.isFinite(line.start) ? line.start : 0;

    // A plain lead goes straight to the whitespace-aware word splitter.
    // Parse both tracks when brackets might change reading alignment.
    const bracketedReading = romanization && SEGMENT_OPEN.test(romanization);
    const baseSegments = multiline?.get(lineIndex) ??
      (SEGMENT_OPEN.test(text) || bracketedReading ? parseSegments(text) : undefined);
    if (baseSegments?.length === 0) continue;
    const singleLead = !baseSegments || (baseSegments.length === 1 && baseSegments[0].kind === "lead");
    const hasBackground = !singleLead && baseSegments.some(segment => segment.kind === "background");
    const lineEnd = getEffectiveLineEnd(sourceLines, lineIndex, lineStart, split, hasBackground, analysis);

    if (singleLead) {
      const reading = bracketedReading && baseSegments
        ? getAlignedSegmentTexts(baseSegments, romanization)?.[0] ?? romanization
        : romanization;
      const words = buildWords(split(baseSegments?.[0].text ?? text), lineStart, lineEnd, reading);
      if (words.length) convertedContent.push(vocalLine(line, lineStart, lineEnd, words));
      continue;
    }

    const hasMultilinePhrase = baseSegments.some(segment => segment.phrase);
    const wholeLineIsBacking = baseSegments.length === 1 && hasMultilinePhrase;
    const romanizedSegments = wholeLineIsBacking ? [stripBracketCharacters(romanization)]
      : getAlignedSegmentTexts(baseSegments, romanization);

    const leadWords: TimedSyllable[] = [];
    const background: TimedVocal[] = [];

    distributeRanges(baseSegments, lineStart, lineEnd, (segment, index, start, end) => {
      const words = buildWords(split(segment.text), start, end, romanizedSegments?.[index]);
      if (!words.length) return;
      if (segment.kind === "lead") {
        leadWords.push(...words);
      } else if (segment.phrase) {
        appendBackingPhrase(segment.phrase, words, start, end, background,
          wholeLineIsBacking ? stripBracketCharacters(translation) : undefined);
      } else {
        capitalizeFirstGeneratedWord(words);
        background.push({ start, end, syllables: words });
      }
    });

    if (leadWords.length) {
      if (!romanizedSegments) assignTransliteration(leadWords, romanization);
      convertedContent.push(vocalLine(line, lineStart, lineEnd, leadWords, background));
      continue;
    }

    if (!background.length) continue;
    // A lone backing row can attach to the preceding lead. A gap or
    // adjacent backing row keeps it separate. For a cross-line phrase,
    // check the neighbor's original text before any segments were joined.
    const before = sourceLines[lineIndex - 1];
    const after = sourceLines[lineIndex + 1];
    const standalone = !hasMultilinePhrase && (
      rowAfterBacking === lineIndex ||
      hasMeaningfulGap(before, line) || hasMeaningfulGap(line, after) ||
      (multiline?.has(lineIndex - 1) && onlyBacking(before)) || onlyBacking(after)
    );
    if (!multiline?.has(lineIndex)) rowAfterBacking = lineIndex + 1;
    if (!standalone) {
      background[0].original = line.original;
      const previous = convertedContent.at(-1);
      if (previous && (previous.opposite ?? false) === (opposite ?? false)) {
        if (!hasMultilinePhrase) background[0].translation = translation || undefined;
        if (previous.background) {
          for (const part of background) previous.background.push(part);
        } else previous.background = background;
        continue;
      }

      if (hasMultilinePhrase) {
        for (const vocal of background) convertedContent.push({
          opposite, backgroundOnly: true, lead: vocal,
        });
        continue;
      }
    }

    // A standalone backing line, or one without a matching previous
    // lead, becomes a lead with its own word timings.
    const combined = joinBackingVocals(background);
    const reading = romanizedSegments?.join(" ") ?? (standalone ? undefined : romanization);
    const words = buildWords(split(combined), lineStart, lineEnd, reading);
    if (words.length) convertedContent.push(vocalLine(line, lineStart, lineEnd, words));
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
