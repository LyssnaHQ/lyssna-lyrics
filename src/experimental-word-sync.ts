import { clamp01 } from "./unit-interval";

// Timing engine from Lyssna Lyrics Legacy, revision c3e02aa. Authored by iPixelGalaxy.
import { collapseWhitespace } from "./whitespace";
import type { Line, Lyrics } from "./lyssna/types";
import { createWordSplitter, type WordUnit } from "./word-segmentation";
import { bracketRanges, stripBracketCharacters } from "./lyric-brackets";
import { assignTransliteration, buildWords, capitalizeFirstGeneratedWord, distributeRanges, getTextWeight,
  type TimedSyllable, type TimedVocal, type TimedGroup } from "./vocal-timing";
export { getCjkSegmentationLocale } from "./word-segmentation";

export type TimeInterval = { start: number; duration: number };
export type AudioAnalysisData = {
  track?: { duration?: number };
  beats: TimeInterval[];
  segments: (TimeInterval & { loudness_max: number; loudness_end?: number; loudness_start?: number })[];
};

// Timing estimates use fractional seconds. Keep the original line for
// metadata and convert to milliseconds only after all word boundaries are set.
type LineTiming = { original: Line; start: number; end: number };

type Segment = {
  kind: "lead" | "background";
  text: string;
  phrase?: TimedVocal;
};

type SplitWords = ReturnType<typeof createWordSplitter>;

type PreparedStaticLine = {
  line: Line;
  blankLinesBefore: number;
};

const SEGMENT_OPEN = /[([{]/;
const BRACKETED_SEGMENT_REGEX = /\[[^[\]]+\]|\([^()]+\)|\{[^{}]+\}/g;
const SUSPICIOUS_LINE_END_EPSILON = 0.05;
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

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

function isVocableLikeLine(text: string, split: SplitWords): boolean {
  const normalized = collapseWhitespace(text);
  // Four or more words only qualify when the phrase has multiple
  // hyphens. Check that before creating a second, lowercase word list.
  if (normalized.indexOf("-") === normalized.lastIndexOf("-") && /(?: [^ ]*){3}/.test(normalized)) return false;
  const lower = normalized.toLowerCase();
  if (!/[a-z]/.test(lower)) return false;
  const words = split(lower);
  if (words.length === 0 || words.length > 5) return false;

  return words.every(({ text: word }) => {
    const stripped = word.replace(/[^a-z]/g, "");
    return (
      stripped.length >= 1 &&
      stripped.length <= 5 &&
      /^(oh|ooh|oooh|whoa|woah|ah|aah|ha|hey|yeah|ya|na|la|da|dum|doo|wo)$/.test(stripped)
    );
  });
}

function getQuietnessScore(loudness: number | undefined): number {
  if (loudness === undefined || Number.isNaN(loudness)) {
    return 0;
  }

  return clamp01((-loudness - 10) / 25);
}

/** Spotify's interval arrays are chronological; find the first inclusive end boundary. */
function firstIntervalEndingAtOrAfter(intervals: TimeInterval[], time: number): number {
  let low = 0;
  let high = intervals.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    const interval = intervals[middle];
    if (interval.start + interval.duration < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

function getSegmentBoundaryPauseStrength(
  analysis: AudioAnalysisData,
  boundaryTime: number,
  currentSegmentIndex = firstIntervalEndingAtOrAfter(analysis.segments, boundaryTime)
): number {
  const currentSegment = analysis.segments[currentSegmentIndex];
  if (!currentSegment || boundaryTime < currentSegment.start) {
    return 0;
  }

  const nextSegment = analysis.segments[currentSegmentIndex + 1];
  const currentQuietness = getQuietnessScore(
    currentSegment.loudness_end ?? currentSegment.loudness_max
  );
  const nextQuietness = getQuietnessScore(
    nextSegment?.loudness_start ?? nextSegment?.loudness_max
  );

  return Math.max(currentQuietness, nextQuietness);
}

// A single internal comma qualifies. For two, require two words between them.
function commaPrefixes(text: string): string[] | null {
  if (!text.includes(",")) return null;
  const normalized = collapseWhitespace(text);
  const first = normalized.indexOf(",");
  if (first <= 0 || normalized.endsWith(",")) return null;

  const prefix = normalized.slice(0, first).trimEnd();
  const second = normalized.indexOf(",", first + 1);
  if (second < 0) return [prefix];
  if (normalized.includes(",", second + 1)) return null;
  if (!normalized.slice(first + 1, second).trim().includes(" ")) return null;
  return [prefix, normalized.slice(0, second).trimEnd()];
}

function getStaticCommaWeight(text: string): number {
  const prefixes = commaPrefixes(text);
  return prefixes ? (prefixes.length === 1 ? 0.18 : 0.1 + 0.18) : 0;
}

function getBaseSpokenLineDuration(text: string, wordUnits: WordUnit[]): number {
  if (!wordUnits.length) return 0.4;

  const totalWeight = wordUnits.reduce(
    (sum, wordUnit) => sum + getTextWeight(wordUnit.text),
    0
  );
  const normalized = text.trimEnd();
  const terminalPause = /[.!?]$/.test(normalized)
    ? 0.12
    : /[,;:]$/.test(normalized)
      ? 0.07
      : 0;

  return Math.max(
    0.4,
    0.18 + wordUnits.length * 0.16 + totalWeight * 0.045 + terminalPause
  );
}

function getStaticGapDuration(
  previousText: string,
  vocable: boolean,
  blankLinesBeforeNext: number
): number {
  const normalized = previousText.trimEnd();
  let duration = 0.12;

  if (/[,:;]$/.test(normalized)) {
    duration += 0.08;
  }

  if (/[.!?]$/.test(normalized)) {
    duration += 0.16;
  }

  if (vocable) {
    duration += 0.04;
  }

  duration += Math.min(blankLinesBeforeNext, 2) * 0.45;

  return duration;
}

function estimateCommaPauseDuration(
  text: string,
  baseDuration: number,
  lineStart: number,
  rawLineEnd: number,
  analysis?: AudioAnalysisData
): number {
  if (!analysis) return 0;

  const prefixes = commaPrefixes(text);
  if (!prefixes) return 0;

  const totalWeight = Math.max(1, getTextWeight(text));
  const rawDuration = rawLineEnd - lineStart;
  const feelsTooLong = rawDuration > baseDuration * 1.55;
  let pauseDuration = 0;

  prefixes.forEach((beforeText, index) => {
    const isLastComma = index === prefixes.length - 1;
    const progress = Math.max(0.08, Math.min(0.92, getTextWeight(beforeText) / totalWeight));
    const targetTime = lineStart + (rawLineEnd - lineStart) * progress;
    const boundary = getBestAudioBoundary(
      analysis,
      lineStart,
      rawLineEnd,
      targetTime,
      true
    );

    const lastCommaNearTail = isLastComma && progress >= 0.45;
    const boundaryWindow = isLastComma
      ? feelsTooLong
        ? lastCommaNearTail
          ? 0.42
          : 0.34
        : lastCommaNearTail
          ? 0.3
          : 0.24
      : 0.18;

    if (boundary !== null && Math.abs(boundary - targetTime) <= boundaryWindow) {
      pauseDuration += isLastComma
        ? feelsTooLong
          ? lastCommaNearTail
            ? 0.24
            : 0.18
          : lastCommaNearTail
            ? 0.16
            : 0.12
        : 0.1;
    }
  });

  return Math.min(pauseDuration, feelsTooLong ? 0.34 : 0.24);
}

function getBestBoundaryAroundTarget(
  analysis: AudioAnalysisData | null | undefined,
  targetTime: number,
  minBoundary: number,
  maxBoundary: number,
  preferPauseBoundaries: boolean = false
): number | null {
  if (!analysis || maxBoundary <= minBoundary) {
    return null;
  }

  const paddedStart = Math.max(0, minBoundary - 0.12);
  const paddedEnd = Math.max(paddedStart + 0.2, maxBoundary + 0.08);

  return getBestAudioBoundary(
    analysis,
    paddedStart,
    paddedEnd,
    targetTime,
    preferPauseBoundaries
  );
}

function getBestAudioBoundary(
  analysis: AudioAnalysisData | null | undefined,
  lineStart: number,
  rawLineEnd: number,
  targetLineEnd: number,
  preferPauseBoundaries: boolean = false
): number | null {
  if (!analysis) return null;

  // An accepted boundary scores at most 0.42 + 0.30. Even the largest
  // pause bonus (0.16) cannot make a point over a second away beat it.
  if (rawLineEnd - 0.08 <= lineStart + 0.12) return null;
  const minBoundary = Math.max(lineStart + 0.12, targetLineEnd - 1);
  const maxBoundary = Math.min(rawLineEnd - 0.08, targetLineEnd + 1);
  if (maxBoundary < minBoundary) return null;

  let bestBoundary: number | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  const considerBoundary = (
    boundaryTime: number,
    penalty: number,
    pauseStrength: number = 0
  ) => {
    if (boundaryTime < minBoundary || boundaryTime > maxBoundary) {
      return;
    }

    const pauseBias = preferPauseBoundaries ? pauseStrength * 0.16 : pauseStrength * 0.08;
    const score = Math.abs(boundaryTime - targetLineEnd) + (penalty - pauseBias);
    if (score < bestScore) {
      bestScore = score;
      bestBoundary = boundaryTime;
    }
  };

  let previousEnd = -Infinity;
  for (let index = firstIntervalEndingAtOrAfter(analysis.segments, minBoundary); index < analysis.segments.length; index++) {
    const segment = analysis.segments[index];
    const segmentEnd = segment.start + segment.duration;
    if (segmentEnd > maxBoundary) break;
    // Equal end times always use the first matching segment.
    if (segmentEnd === previousEnd) continue;
    previousEnd = segmentEnd;
    const pauseStrength = getSegmentBoundaryPauseStrength(analysis, segmentEnd, index);
    const penalty = pauseStrength >= 0.2 ? 0 : preferPauseBoundaries ? 0.22 : 0.08;
    considerBoundary(segmentEnd, penalty, pauseStrength);
  }

  for (let index = firstIntervalEndingAtOrAfter(analysis.beats, minBoundary); index < analysis.beats.length; index++) {
    const beat = analysis.beats[index];
    const beatEnd = beat.start + beat.duration;
    if (beatEnd > maxBoundary) break;
    const pauseStrength = getSegmentBoundaryPauseStrength(analysis, beatEnd);
    const penalty = preferPauseBoundaries
      ? 0.3
      : pauseStrength >= 0.2
        ? 0.1
        : 0.18;

    considerBoundary(beatEnd, penalty, pauseStrength);
  }

  if (bestBoundary === null) {
    return null;
  }

  if (Math.abs(bestBoundary - targetLineEnd) > 0.42) {
    return null;
  }

  return bestBoundary;
}

function getEffectiveLineEnd(
  lines: LineTiming[],
  index: number,
  lineStart: number,
  split: SplitWords,
  hasBackgroundSegments: boolean,
  analysis?: AudioAnalysisData
): number {
  const line = lines[index];
  const rawLineEnd = Number.isFinite(line.end)
    ? Math.max(lineStart, line.end)
    : lineStart;
  const nextLineStart = getSafeLineStartTime(lines[index + 1]);

  if (nextLineStart === null) {
    return rawLineEnd;
  }

  if (Math.abs(rawLineEnd - nextLineStart) > SUSPICIOUS_LINE_END_EPSILON) {
    return rawLineEnd;
  }

  const rawDuration = rawLineEnd - lineStart;
  const backgroundMultiplier = hasBackgroundSegments ? 1.2 : 1;
  const isVocableLine = isVocableLikeLine(line.original.text, split);
  const vocableMultiplier = isVocableLine ? 1.65 : 1;
  const base = getBaseSpokenLineDuration(line.original.text, split(line.original.text));
  const pause = estimateCommaPauseDuration(line.original.text, base, lineStart, rawLineEnd, analysis);
  const predictedDuration = (base + pause) * backgroundMultiplier * vocableMultiplier;

  const suspiciousThreshold =
    (hasBackgroundSegments ? 1.95 : 1.6) *
    (isVocableLine ? 1.42 : 1);

  if (rawDuration <= predictedDuration * suspiciousThreshold) {
    return rawLineEnd;
  }

  const trimMultiplier = hasBackgroundSegments
    ? 1.1
    : isVocableLine
      ? 1.62
      : 1.22;
  const estimatedLineEnd = Math.min(rawLineEnd, lineStart + predictedDuration * trimMultiplier);
  const audioAssistedLineEnd = getBestAudioBoundary(
    analysis,
    lineStart,
    rawLineEnd,
    estimatedLineEnd
  );

  return audioAssistedLineEnd ?? estimatedLineEnd;
}

function getPreparedStaticLines(lines: Line[]): PreparedStaticLine[] {
  const preparedLines: PreparedStaticLine[] = [];
  let blankLinesBefore = 0;

  lines.forEach((line) => {
    if (!line.text?.trim()) {
      blankLinesBefore += 1;
      return;
    }

    preparedLines.push({
      line,
      blankLinesBefore,
    });

    blankLinesBefore = 0;
  });

  return preparedLines;
}

function getTrackDurationSeconds(
  analysis?: AudioAnalysisData | null,
  fallbackDurationSeconds?: number
): number {
  if (analysis?.track?.duration && Number.isFinite(analysis.track.duration) && analysis.track.duration > 0) {
    return analysis.track.duration;
  }

  if (fallbackDurationSeconds && Number.isFinite(fallbackDurationSeconds) && fallbackDurationSeconds > 0) {
    return fallbackDurationSeconds;
  }

  return 0;
}

function getStaticLyricsTimingWindow(
  trackDuration: number,
  totalWeight: number,
  analysis?: AudioAnalysisData | null,
  leadingBlankLines = 0
): { start: number; end: number } | null {
  const extraDuration = Math.max(0, trackDuration - totalWeight);
  const maxIntroMargin = Math.min(8, trackDuration * 0.16);
  const maxOutroMargin = Math.min(10, trackDuration * 0.18);
  const introBias = 0.18 + Math.min(leadingBlankLines, 3) * 0.7;
  const introSpread = extraDuration * 0.05;
  const introCap = Math.min(maxIntroMargin, 3.1 + Math.min(leadingBlankLines, 3) * 0.55);

  let start = clamp(introBias + introSpread, 0.12, Math.max(0.18, introCap));
  let end = trackDuration - clamp(0.45 + extraDuration * 0.28, 0.55, maxOutroMargin);

  if (end - start < Math.min(6, trackDuration * 0.4)) {
    start = clamp(trackDuration * 0.04, 0.2, Math.max(0.2, trackDuration * 0.12));
    end = trackDuration - clamp(trackDuration * 0.05, 0.35, Math.max(0.35, trackDuration * 0.14));
  }

  if (analysis) {
    const snappedStart = getBestBoundaryAroundTarget(
      analysis,
      start,
      Math.max(0, start - 0.35),
      Math.min(end - 1.5, start + 0.8 + Math.min(leadingBlankLines, 2) * 0.25),
      false
    );
    const snappedEnd = getBestBoundaryAroundTarget(
      analysis,
      end,
      Math.max(start + 1.5, end - 1.6),
      Math.min(trackDuration, end + 1.8),
      true
    );

    if (snappedStart !== null) {
      start = snappedStart;
    }

    if (snappedEnd !== null) {
      end = snappedEnd;
    }
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 4) {
    return null;
  }

  return { start, end };
}

function estimateLineTiming(
  lines: Line[],
  split: SplitWords,
  analysis?: AudioAnalysisData | null,
  fallbackDurationSeconds?: number
) {
  const trackDuration = getTrackDurationSeconds(analysis, fallbackDurationSeconds);
  if (trackDuration < 8) return null;
  const preparedLines = getPreparedStaticLines(lines);
  if (!preparedLines.length) {
    return null;
  }

  const lineWeights: number[] = [];
  const gapWeights: number[] = [];
  preparedLines.forEach(({ line }, index) => {
    const text = line.text;
    const vocable = isVocableLikeLine(text, split);
    const duration = getBaseSpokenLineDuration(text, split(text)) + getStaticCommaWeight(text);
    lineWeights.push(vocable ? duration * 1.2 : duration);
    const next = preparedLines[index + 1];
    if (next) gapWeights.push(getStaticGapDuration(text, vocable, next.blankLinesBefore));
  });
  const totalWeight =
    lineWeights.reduce((sum, weight) => sum + weight, 0) +
    gapWeights.reduce((sum, weight) => sum + weight, 0);

  if (totalWeight <= 0) return null;
  const timingWindow = getStaticLyricsTimingWindow(trackDuration, totalWeight, analysis, preparedLines[0].blankLinesBefore);
  if (!timingWindow) return null;

  const scale = (timingWindow.end - timingWindow.start) / totalWeight;
  const syntheticLines: LineTiming[] = [];
  let cursor = timingWindow.start;

  preparedLines.forEach((entry, index) => {
    const lineText = entry.line.text;
    const minimumLineDuration = Math.max(
      0.34,
      split(lineText).length * 0.09
    );
    const targetLineDuration = Math.max(minimumLineDuration, lineWeights[index] * scale);
    const isLastLine = index === preparedLines.length - 1;
    const targetLineEnd = isLastLine
      ? timingWindow.end
      : Math.min(timingWindow.end, cursor + targetLineDuration);
    const lineStart = index === 0
      ? getBestBoundaryAroundTarget(
          analysis,
          cursor,
          Math.max(0, cursor - 0.25),
          Math.min(timingWindow.end - minimumLineDuration, cursor + 0.65),
          false
        ) ?? cursor
      : cursor;
    const preferPauseBoundary = /[,:;.!?]$/.test(lineText.trimEnd());
    let lineEnd = getBestAudioBoundary(
      analysis,
      lineStart,
      Math.min(timingWindow.end, targetLineEnd + (preferPauseBoundary ? 0.75 : 0.5)),
      targetLineEnd,
      preferPauseBoundary
    ) ?? targetLineEnd;

    lineEnd = Math.max(lineStart + minimumLineDuration, Math.min(lineEnd, timingWindow.end));

    syntheticLines.push({ original: entry.line, start: lineStart, end: lineEnd });

    if (isLastLine) {
      return;
    }

    const nextEntry = preparedLines[index + 1];
    const minimumGapDuration = (nextEntry?.blankLinesBefore ?? 0) > 0 ? 0.16 : 0.06;
    const targetNextStart = Math.min(
      timingWindow.end,
      lineEnd + Math.max(minimumGapDuration, gapWeights[index] * scale)
    );
    const nextStart = getBestBoundaryAroundTarget(
      analysis,
      targetNextStart,
      lineEnd + minimumGapDuration,
      Math.min(timingWindow.end, targetNextStart + 0.8),
      true
    ) ?? targetNextStart;

    cursor = Math.max(lineEnd + minimumGapDuration, nextStart);
  });

  return syntheticLines;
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
      const words = buildWords(split(baseSegments[0].text), lineStart, lineEnd);
      if (line.original.romanization) {
        const text = line.original.romanization;
        const reading = SEGMENT_OPEN.test(text) ? getAlignedSegmentTexts(baseSegments, text)?.[0] ?? text : text;
        assignTransliteration(words, reading);
      }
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
      const generatedWords = buildWords(split(segment.text), start, end);
      if (!generatedWords.length) return;

      if (romanizedSegments?.[index]) {
        assignTransliteration(generatedWords, romanizedSegments[index]);
      }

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
    const words = buildWords(split(text), lineStart, end);
    if (words.length) {
      assignTransliteration(words, romanizedSegments?.join(" ") ?? (standalone ? undefined : line.original.romanization));
      convertedContent.push(vocalLine(line, lineStart, end, words));
    }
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
