// Timing engine from Lyssna Lyrics Legacy, revision c3e02aa. Authored by iPixelGalaxy.
import type { Line, Word } from "./lyssna/types";
import { createWordSplitter, splitWords, type WordUnit } from "./word-segmentation";
export { getCjkSegmentationLocale } from "./word-segmentation";

export type TimeInterval = { start: number; duration: number };
export type AudioAnalysisData = {
  track?: { duration?: number };
  beats: TimeInterval[];
  segments: (TimeInterval & { loudness_max: number; loudness_end?: number; loudness_start?: number })[];
};

type LineLyricsEntry = {
  Type?: "Vocal" | string;
  Text: string;
  StartTime?: number;
  EndTime?: number;
  TranslatedText?: string;
  TransliteratedText?: string;
  OppositeAligned?: boolean;
  original?: Line;
};

type StaticLyricsEntry = {
  Text: string;
  TranslatedText?: string;
  TransliteratedText?: string;
  OppositeAligned?: boolean;
  original?: Line;
};

type GeneratedWord = {
  Text: string;
  StartTime: number;
  EndTime: number;
  IsPartOfWord: boolean;
  TransliteratedText?: string;
  sung_by?: Word["sung_by"];
};

type GeneratedBackground = {
  StartTime: number;
  EndTime: number;
  Syllables: GeneratedWord[];
  TranslatedText?: string;
  original?: Line;
};

type GeneratedLine = {
  Type: "Vocal";
  OppositeAligned?: boolean;
  BackgroundOnly?: boolean;
  Lead: GeneratedBackground;
  Background?: GeneratedBackground[];
};

type SyllableLyricsEntry = {
  Type?: string;
  Lead?: GeneratedBackground;
  Background?: GeneratedBackground[];
  [key: string]: unknown;
};

type Segment = {
  kind: "lead" | "background";
  text: string;
  phrase?: GeneratedBackground;
};

type SplitWords = ReturnType<typeof createWordSplitter>;

type PreparedStaticLine = {
  line: StaticLyricsEntry;
  blankLinesBefore: number;
};

const BRACKETED_SEGMENT_REGEX = /(\[[^[\]]+\]|\([^()]+\)|\{[^{}]+\})/g;
const BRACKETED_SEGMENT_TEST = /^(\[[^[\]]+\]|\([^()]+\)|\{[^{}]+\})$/;
const BRACKET_CHARACTER_REGEX = /[\[\](){}\uFF08\uFF09【】]/g;
const OPEN_BRACKET_TEST = /[([\{\uFF08【]/;
const BRACKET_PAIRS: ReadonlyMap<string, string> = new Map([
  ["(", ")"], ["[", "]"], ["{", "}"], ["（", "）"], ["【", "】"],
]);
const SUSPICIOUS_LINE_END_EPSILON = 0.05;
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function normalizeText(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function stripBracketCharacters(text: string | undefined): string {
  return normalizeText(text?.replace(BRACKET_CHARACTER_REGEX, " "));
}

function getTextWeight(text: string): number {
  const compact = text.replace(/[\s.,!?;:'"()[\]{}\-—–…@#$%^&*~`]/g, "");

  return Math.max(1, compact.length || text.trim().length);
}

function parseSegments(text: string | undefined): Segment[] {
  const normalized = normalizeText(text);
  if (!normalized) return [];

  if (!/[([{]/.test(normalized)) return [{ kind: "lead", text: normalized }];
  const segments: Segment[] = [];
  const parts = normalized.split(BRACKETED_SEGMENT_REGEX);

  parts.forEach((part) => {
    const piece = part.trim();
    if (!piece) return;

    if (BRACKETED_SEGMENT_TEST.test(piece)) {
      const inner = piece.slice(1, -1).trim();
      if (inner) {
        segments.push({
          kind: "background",
          text: inner,
        });
      }
      return;
    }

    segments.push({
      kind: "lead",
      text: piece,
    });
  });

  return segments.length > 0
    ? segments
    : [
        {
          kind: "lead",
          text: normalized,
        },
      ];
}

/** Identify one backing phrase across timed rows without collapsing their timestamps. */
function multilineBackgroundSegments(lines: LineLyricsEntry[]) {
  const texts = lines.map(line => line.Text ?? "");
  const lyrics = texts.join("\n");
  const segments = new Map<number, Segment[]>();
  if (!/[（(]/.test(lyrics)) return segments;

  let offset = 0;
  const starts = texts.map(text => {
    const start = offset;
    offset += text.length + 1;
    return start;
  });
  const ends = new Map<number, number>();
  let first = 0;
  for (const range of bracketRanges(lyrics)) {
    if (lyrics[range.start] !== "(" && lyrics[range.start] !== "（") continue;
    while (first + 1 < starts.length && starts[first + 1] <= range.start) first++;
    let last = first;
    while (last + 1 < starts.length && starts[last + 1] < range.end) last++;
    if (last === first || lines.slice(first, last + 1).some(line =>
      (line.Type !== undefined && line.Type !== "Vocal") || !!line.OppositeAligned !== !!lines[first].OppositeAligned)) continue;
    if (lines.slice(first + 1, last + 1).some(line => line.original?.section)) continue;

    const phrase: GeneratedBackground = { StartTime: 0, EndTime: 0, Syllables: [] };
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

function capitalizeLeadingLetter(text: string | undefined): string | undefined {
  if (!text) return text;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const isAlphabetic = char.toLowerCase() !== char.toUpperCase();
    if (!isAlphabetic) {
      continue;
    }

    if (char === char.toLowerCase()) {
      return `${text.slice(0, index)}${char.toUpperCase()}${text.slice(index + 1)}`;
    }

    if (char === char.toUpperCase()) {
      return text;
    }
  }

  return text;
}

function capitalizeFirstGeneratedWord(words: GeneratedWord[]) {
  if (!words.length) return;

  words[0].Text = capitalizeLeadingLetter(words[0].Text) ?? words[0].Text;

  if (words[0].TransliteratedText !== undefined) {
    words[0].TransliteratedText = capitalizeLeadingLetter(words[0].TransliteratedText);
  }
}

function distributeRanges<T extends { text: string }>(
  parts: T[],
  startTime: number,
  endTime: number,
  emit: (part: T, index: number, start: number, end: number) => void
) {
  if (!parts.length) return;
  const start = Number.isFinite(startTime) ? startTime : 0;
  const end = Number.isFinite(endTime) ? Math.max(start, endTime) : start;
  if (parts.length === 1) return emit(parts[0], 0, start, end);

  // Keep cumulative weights only. The last part ends exactly at the supplied time.
  let total = 0;
  const weights = parts.map(part => total += getTextWeight(part.text));
  const duration = end - start;
  let cursor = start;
  for (let i = 0; i < parts.length; i++) {
    const next = i === parts.length - 1 || duration <= 0 ? end : start + (duration * weights[i]) / total;
    emit(parts[i], i, cursor, next);
    cursor = next;
  }
}

function distributeTextByWeight(text: string, baseWords: string[]): string[] {
  if (!baseWords.length) return [];

  const normalized = normalizeText(text);
  if (!normalized) {
    return new Array(baseWords.length).fill("");
  }

  if (baseWords.length === 1) {
    return [normalized];
  }

  const weights = baseWords.map((word) => getTextWeight(word));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const sliceLengths = new Array(baseWords.length).fill(0);

  if (normalized.length >= baseWords.length) {
    sliceLengths.fill(1);

    const remainingChars = normalized.length - baseWords.length;
    let consumedWeight = 0;
    let assignedExtra = 0;

    for (let index = 0; index < weights.length; index += 1) {
      const isLast = index === weights.length - 1;

      if (isLast) {
        sliceLengths[index] += remainingChars - assignedExtra;
        break;
      }

      consumedWeight += weights[index];

      const targetAssignedExtra = Math.round((remainingChars * consumedWeight) / totalWeight);
      const extraForThisGroup = Math.max(0, targetAssignedExtra - assignedExtra);

      sliceLengths[index] += extraForThisGroup;
      assignedExtra += extraForThisGroup;
    }
  } else {
    for (let index = 0; index < normalized.length; index += 1) {
      sliceLengths[index] = 1;
    }
  }

  const parts: string[] = [];
  let cursor = 0;

  sliceLengths.forEach((sliceLength) => {
    parts.push(normalized.slice(cursor, cursor + sliceLength).trim());
    cursor += sliceLength;
  });

  if (parts.length > 0 && cursor < normalized.length) {
    parts[parts.length - 1] = `${parts[parts.length - 1]}${normalized.slice(cursor)}`.trim();
  }

  return parts;
}

function getTransformedWords(text: string | undefined, baseWords: string[]): string[] | null {
  if (!text) return null;

  const normalized = normalizeText(text);
  if (!normalized) return new Array(baseWords.length).fill("");

  const transformedWords = splitWords(normalized).map((unit) => unit.text);
  if (transformedWords.length === baseWords.length) {
    return transformedWords;
  }

  return distributeTextByWeight(normalized, baseWords);
}

function assignTransliteration(
  words: GeneratedWord[],
  transformedText: string | undefined
) {
  if (!words.length || !transformedText) return;

  const transformedWords = getTransformedWords(
    transformedText,
    words.map((word) => word.Text)
  );

  if (!transformedWords) return;

  words.forEach((word, index) => {
    const value = transformedWords[index];
    if (value !== undefined) {
      word.TransliteratedText = value;
    }
  });
}

function buildWords(
  wordUnits: WordUnit[],
  startTime: number,
  endTime: number
): GeneratedWord[] {
  const words: GeneratedWord[] = [];
  distributeRanges(wordUnits, startTime, endTime, (unit, _, start, end) => {
    words.push({
      Text: unit.text,
      StartTime: start,
      EndTime: end,
      IsPartOfWord: unit.isPartOfWord,
    });
  });
  return words;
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

function createFallbackLead(
  line: LineLyricsEntry,
  TransliteratedText?: string,
): GeneratedLine | null {
  const lineStart = Number.isFinite(line.StartTime) ? (line.StartTime as number) : 0;
  const lineEnd = Number.isFinite(line.EndTime)
    ? Math.max(lineStart, line.EndTime as number)
    : lineStart;
  const leadWords = buildWords(splitWords(line.Text), lineStart, lineEnd);

  if (!leadWords.length) return null;

  assignTransliteration(leadWords, TransliteratedText);

  return {
    Type: "Vocal",
    OppositeAligned: line.OppositeAligned ?? false,
    Lead: {
      StartTime: lineStart,
      EndTime: lineEnd,
      Syllables: leadWords,
      TranslatedText: line.TranslatedText,
      original: line.original,
    },
  };
}

function isBackgroundOnlySegments(segments: Segment[]): boolean {
  return segments.length > 0 && segments.every((segment) => segment.kind === "background");
}

function getSafeLineStartTime(line: LineLyricsEntry | undefined): number | null {
  if (!line || !Number.isFinite(line.StartTime)) return null;
  return line.StartTime as number;
}

function getSafeLineEndTime(line: LineLyricsEntry | undefined): number | null {
  if (!line || !Number.isFinite(line.EndTime)) return null;
  return line.EndTime as number;
}

function hasMeaningfulGap(
  previousLine: LineLyricsEntry | undefined,
  currentLine: LineLyricsEntry,
  nextLine: LineLyricsEntry | undefined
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
  lines: LineLyricsEntry[],
  index: number,
  segments: Segment[]
): boolean {
  if (!isBackgroundOnlySegments(segments)) {
    return false;
  }

  const previousSegments = index > 0 ? parseSegments(lines[index - 1]?.Text) : [];
  const nextSegments =
    index < lines.length - 1 ? parseSegments(lines[index + 1]?.Text) : [];

  const repeatedBackgroundOnly =
    isBackgroundOnlySegments(previousSegments) ||
    isBackgroundOnlySegments(nextSegments);

  if (repeatedBackgroundOnly) {
    return true;
  }

  return hasMeaningfulGap(lines[index - 1], lines[index], lines[index + 1]);
}

function joinGeneratedWords(words: GeneratedWord[]): string {
  return words.reduce((joinedText, word, index) => {
    if (index === 0) return word.Text;
    return word.IsPartOfWord ? `${joinedText}${word.Text}` : `${joinedText} ${word.Text}`;
  }, "");
}

function isVocableLikeLine(text: string, split: SplitWords): boolean {
  const normalized = normalizeText(text).toLowerCase();
  if (!/[a-z]/.test(normalized)) return false;

  const words = split(normalized);
  if (words.length === 0 || words.length > 5) return false;
  if (normalized.indexOf("-") === normalized.lastIndexOf("-") && normalized.split(" ").length > 3) {
    return false;
  }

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

  return Math.max(0, Math.min(1, (-loudness - 10) / 25));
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
  const normalized = normalizeText(text);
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
  lines: LineLyricsEntry[],
  index: number,
  line: LineLyricsEntry,
  split: SplitWords,
  hasBackgroundSegments: boolean,
  analysis?: AudioAnalysisData
): number {
  const lineStart = Number.isFinite(line.StartTime) ? (line.StartTime as number) : 0;
  const rawLineEnd = Number.isFinite(line.EndTime)
    ? Math.max(lineStart, line.EndTime as number)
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
  const isVocableLine = isVocableLikeLine(line.Text, split);
  const vocableMultiplier = isVocableLine ? 1.65 : 1;
  const base = getBaseSpokenLineDuration(line.Text, split(line.Text));
  const pause = estimateCommaPauseDuration(line.Text, base, lineStart, rawLineEnd, analysis);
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

function getPreparedStaticLines(lines: StaticLyricsEntry[]): PreparedStaticLine[] {
  const preparedLines: PreparedStaticLine[] = [];
  let blankLinesBefore = 0;

  lines.forEach((line) => {
    if (!line.Text?.trim()) {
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
  lineWeights: number[],
  gapWeights: number[],
  analysis?: AudioAnalysisData | null,
  fallbackDurationSeconds?: number,
  leadingBlankLines: number = 0
): { start: number; end: number } | null {
  const trackDuration = getTrackDurationSeconds(analysis, fallbackDurationSeconds);
  if (trackDuration < 8) {
    return null;
  }

  const estimatedLyricsDuration =
    lineWeights.reduce((sum, duration) => sum + duration, 0) +
    gapWeights.reduce((sum, duration) => sum + duration, 0);
  const extraDuration = Math.max(0, trackDuration - estimatedLyricsDuration);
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

function buildStaticSyntheticLineLyrics(
  lyrics: any,
  split: SplitWords,
  analysis?: AudioAnalysisData | null,
  fallbackDurationSeconds?: number
) {
  if (lyrics?.Type !== "Static" || !Array.isArray(lyrics.Lines)) {
    return null;
  }

  const preparedLines = getPreparedStaticLines(lyrics.Lines as StaticLyricsEntry[]);
  if (!preparedLines.length) {
    return null;
  }

  const lineWeights: number[] = [];
  const gapWeights: number[] = [];
  preparedLines.forEach(({ line }, index) => {
    const text = line.Text;
    const vocable = isVocableLikeLine(text, split);
    const duration = getBaseSpokenLineDuration(text, split(text)) + getStaticCommaWeight(text);
    lineWeights.push(vocable ? duration * 1.2 : duration);
    const next = preparedLines[index + 1];
    if (next) gapWeights.push(getStaticGapDuration(text, vocable, next.blankLinesBefore));
  });
  const timingWindow = getStaticLyricsTimingWindow(
    lineWeights,
    gapWeights,
    analysis,
    fallbackDurationSeconds,
    preparedLines[0]?.blankLinesBefore ?? 0
  );

  if (!timingWindow) {
    return null;
  }

  const totalWeight =
    lineWeights.reduce((sum, weight) => sum + weight, 0) +
    gapWeights.reduce((sum, weight) => sum + weight, 0);

  if (totalWeight <= 0) {
    return null;
  }

  const scale = (timingWindow.end - timingWindow.start) / totalWeight;
  const syntheticLines: LineLyricsEntry[] = [];
  let cursor = timingWindow.start;

  preparedLines.forEach((entry, index) => {
    const lineText = entry.line.Text;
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

    syntheticLines.push({
      Type: "Vocal",
      Text: lineText,
      TranslatedText: entry.line.TranslatedText,
      TransliteratedText: entry.line.TransliteratedText,
      OppositeAligned: entry.line.OppositeAligned,
      original: entry.line.original,
      StartTime: lineStart,
      EndTime: lineEnd,
    });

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

  return {
    ...lyrics,
    Type: "Line",
    Content: syntheticLines,
  };
}

export function ConvertLineLyricsToExperimentalWordSync(
  lyrics: any,
  analysis?: AudioAnalysisData | null
) {
  return convertLines(lyrics, createWordSplitter(), analysis);
}

function convertLines(lyrics: any, split: SplitWords, analysis?: AudioAnalysisData | null) {
  if (lyrics?.Type !== "Line" || !Array.isArray(lyrics.Content)) {
    return lyrics;
  }

  const sourceLines = lyrics.Content as LineLyricsEntry[];
  const multiline = multilineBackgroundSegments(sourceLines);
  const convertedContent: GeneratedLine[] = [];

  for (let lineIndex = 0; lineIndex < sourceLines.length; lineIndex += 1) {
    const line = sourceLines[lineIndex];
    if (line.Type !== undefined && line.Type !== "Vocal") {
      continue;
    }

    if (!line.Text?.trim()) {
      continue;
    }

    const lineStart = Number.isFinite(line.StartTime) ? (line.StartTime as number) : 0;
    const multilineSegments = multiline.get(lineIndex);
    if (multilineSegments?.length === 0) continue;
    const baseSegments = multilineSegments ?? parseSegments(line.Text);
    const hasMultilinePhrase = baseSegments.some(segment => segment.phrase);
    const wholeLineIsBacking = baseSegments.length === 1 && hasMultilinePhrase;
    const hasBackgroundSegments = baseSegments.some(
      (segment) => segment.kind === "background"
    );
    const lineEnd = getEffectiveLineEnd(
      sourceLines,
      lineIndex,
      line,
      split,
      hasBackgroundSegments,
      analysis ?? undefined
    );

    if (!baseSegments.length) {
      const fallback = createFallbackLead(
        {
          ...line,
          EndTime: lineEnd,
        },
        line.TransliteratedText,
      );
      if (fallback) convertedContent.push(fallback);
      continue;
    }

    const romanizedSegments = wholeLineIsBacking ? [stripBracketCharacters(line.TransliteratedText)]
      : getAlignedSegmentTexts(baseSegments, line.TransliteratedText);

    const leadWords: GeneratedWord[] = [];
    const background: GeneratedBackground[] = [];

    distributeRanges(baseSegments, lineStart, lineEnd, (segment, index, start, end) => {
      const generatedWords = buildWords(split(segment.text), start, end);
      if (!generatedWords.length) return;

      if (romanizedSegments?.[index]) {
        assignTransliteration(generatedWords, romanizedSegments[index]);
      }

      if (segment.kind === "background") {
        if (segment.phrase) {
          const phrase = segment.phrase;
          const previous = phrase.Syllables.at(-1);
          if (previous) {
            previous.Text = withPhraseComma(previous.Text);
            if (previous.TransliteratedText) previous.TransliteratedText = withPhraseComma(previous.TransliteratedText);
            previous.IsPartOfWord = false;
            const first = generatedWords[0];
            first.Text = lowercaseInitial(first.Text);
            if (first.TransliteratedText) first.TransliteratedText = lowercaseInitial(first.TransliteratedText);
          } else {
            capitalizeFirstGeneratedWord(generatedWords);
            phrase.StartTime = start;
            background.push(phrase);
          }
          phrase.EndTime = Math.max(phrase.EndTime, end);
          phrase.Syllables.push(...generatedWords);
          const translation = wholeLineIsBacking && stripBracketCharacters(line.TranslatedText);
          if (translation) phrase.TranslatedText = phrase.TranslatedText
            ? `${withPhraseComma(phrase.TranslatedText)} ${lowercaseInitial(translation)}` : translation;
          return;
        }
        capitalizeFirstGeneratedWord(generatedWords);
        background.push({
          StartTime: start,
          EndTime: end,
          Syllables: generatedWords,
        });
        return;
      }

      leadWords.push(...generatedWords);
    });

    if (!romanizedSegments && leadWords.length > 0) {
      assignTransliteration(leadWords, line.TransliteratedText);
    }

    if (leadWords.length > 0) {
      convertedContent.push({
        Type: "Vocal",
        OppositeAligned: line.OppositeAligned ?? false,
        Lead: {
          StartTime: lineStart,
          EndTime: lineEnd,
          Syllables: leadWords,
          TranslatedText: line.TranslatedText,
          original: line.original,
        },
        ...(background.length > 0 ? { Background: background } : {}),
      });
      continue;
    }

    if (!hasMultilinePhrase && shouldKeepBackgroundOnlyLineAsLead(sourceLines, lineIndex, baseSegments)) {
      const fallbackLead = createFallbackLead(
        {
          ...line,
          Text: background.map((entry) => joinGeneratedWords(entry.Syllables)).join(" "),
          EndTime: lineEnd,
        },
        romanizedSegments?.join(" "),
      );

      if (fallbackLead) {
        convertedContent.push(fallbackLead);
      }
      continue;
    }

    if (background.length) background[0].original = line.original;
    const previousLine = convertedContent[convertedContent.length - 1];
    if (
      previousLine &&
      (previousLine.OppositeAligned ?? false) === (line.OppositeAligned ?? false) &&
      background.length > 0
    ) {
      if (!hasMultilinePhrase) background[0].TranslatedText = line.TranslatedText;
      previousLine.Background = [...(previousLine.Background ?? []), ...background];
      continue;
    }

    if (hasMultilinePhrase) {
      for (const vocal of background) convertedContent.push({
        Type: "Vocal", OppositeAligned: line.OppositeAligned, BackgroundOnly: true, Lead: vocal,
      });
      continue;
    }

    const fallbackLead = createFallbackLead(
      {
        ...line,
        Text: background
          .map((entry) => joinGeneratedWords(entry.Syllables))
          .join(" "),
        EndTime: lineEnd,
      },
      romanizedSegments?.join(" ") ?? line.TransliteratedText,
    );

    if (fallbackLead) {
      convertedContent.push(fallbackLead);
    }
  }

  if (!convertedContent.length) return lyrics;

  return {
    ...lyrics,
    Type: "Syllable",
    Content: convertedContent,
    experimentalWordSync: true,
  };
}

export function ConvertStaticLyricsToExperimentalWordSync(
  lyrics: any,
  analysis?: AudioAnalysisData | null,
  fallbackDurationSeconds?: number
) {
  const split = createWordSplitter();
  const syntheticLineLyrics = buildStaticSyntheticLineLyrics(
    lyrics,
    split,
    analysis,
    fallbackDurationSeconds
  );

  if (!syntheticLineLyrics) {
    return lyrics;
  }

  return convertLines(syntheticLineLyrics, split, analysis);
}

function appleWordParts(text: string | undefined): WordUnit[] | null {
  const trimmed = text?.trim() ?? "";
  if (!/[\s-]/.test(trimmed)) return null;
  const parts = splitWords(trimmed, false);
  return parts.length > 1 ? parts : null;
}

function hasAppleWordSyncRepairs(lyrics: any): boolean {
  if (lyrics?.Type !== "Syllable" || !Array.isArray(lyrics.Content)) return false;
  for (const line of lyrics.Content as SyllableLyricsEntry[]) {
    if (line.Type !== undefined && line.Type !== "Vocal") continue;
    for (const word of line.Lead?.Syllables ?? []) {
      if (OPEN_BRACKET_TEST.test(word.Text) || appleWordParts(word.Text)) return true;
    }
    for (const background of line.Background ?? []) {
      for (const word of background.Syllables ?? []) {
        if (appleWordParts(word.Text)) return true;
      }
    }
  }
  return false;
}

function splitAppleSyllables(syllables: GeneratedWord[]): {
  syllables: GeneratedWord[];
  didSplit: boolean;
} {
  let splitSyllables: GeneratedWord[] | null = null;

  syllables.forEach((syllable, index) => {
    const parts = appleWordParts(syllable.Text);
    if (!parts) {
      splitSyllables?.push(syllable);
      return;
    }

    const generatedWords = buildWords(parts, syllable.StartTime, syllable.EndTime);
    // A span can end mid-word, such as "know to" followed by "gether".
    generatedWords[generatedWords.length - 1].IsPartOfWord = syllable.IsPartOfWord;
    for (const word of generatedWords) word.sung_by = syllable.sung_by;
    assignTransliteration(generatedWords, syllable.TransliteratedText);
    splitSyllables ??= syllables.slice(0, index);
    splitSyllables.push(...generatedWords);
  });

  return { syllables: splitSyllables ?? syllables, didSplit: splitSyllables !== null };
}

function bracketRanges(text: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  const open: { start: number; close: string }[] = [];
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    const close = BRACKET_PAIRS.get(char);
    if (close) {
      open.push({ start: index, close });
    } else if (open.at(-1)?.close === char) {
      const { start } = open.pop()!;
      if (!open.length && stripBracketCharacters(text.slice(start, index + 1))) {
        ranges.push({ start, end: index + 1 });
      }
    }
  }
  return ranges;
}

function separateBracketedSyllables(words: GeneratedWord[]) {
  const ranges = bracketRanges(words.map(word => word.Text).join(""));
  if (!ranges.length) return null;

  const lead: GeneratedWord[] = [];
  const groups: GeneratedWord[][] = ranges.map(() => []);
  let offset = 0;
  let rangeIndex = 0;
  for (const word of words) {
    const end = offset + word.Text.length;
    let start = offset;
    while (start < end) {
      const range = ranges[rangeIndex];
      const background = Boolean(range && start >= range.start);
      const limit = Math.min(end, range ? (background ? range.end : range.start) : end);
      const original = word.Text.slice(start - offset, limit - offset);
      const text = background ? stripBracketCharacters(original) : original.trim();
      if (text) {
        const destination = background ? groups[rangeIndex] : lead;
        if (!background && start === offset && limit === end) {
          destination.push(word);
        } else {
          // Both parts keep the original span's timing when the provider timed them together.
          const wholeText = text === stripBracketCharacters(word.Text);
          destination.push({
            ...word,
            Text: text,
            IsPartOfWord: limit === end && word.IsPartOfWord,
            TransliteratedText: wholeText && word.TransliteratedText !== undefined
              ? stripBracketCharacters(word.TransliteratedText) : undefined,
          });
        }
      }
      if (range && limit === range.end) rangeIndex++;
      start = limit;
    }
    offset = end;
  }

  const background: GeneratedBackground[] = groups.filter(group => group.length > 0).map(group => {
    capitalizeFirstGeneratedWord(group);
    return { StartTime: group[0].StartTime, EndTime: group.at(-1)!.EndTime, Syllables: group };
  });
  return background.length ? { lead, background } : null;
}

export function ExtractBracketBackgroundVocals(lyrics: any, preserveStandalone = false): any {
  if (!Array.isArray(lyrics?.Content)) return lyrics;
  if (lyrics.Type !== "Syllable") return lyrics;
  const lines = lyrics.Content as SyllableLyricsEntry[];
  if (!lines.some(line => line.Lead?.Syllables?.some(word => OPEN_BRACKET_TEST.test(word.Text)))) return lyrics;

  const content: SyllableLyricsEntry[] = [];
  let pendingBackground: GeneratedBackground[] = [];
  let changed = false;

  for (const line of lines) {
    if (line.Type !== undefined && line.Type !== "Vocal") {
      content.push(line);
      continue;
    }

    const originalLead = line.Lead;
    const originalSyllables = originalLead?.Syllables ?? [];
    const separated = originalSyllables.some(word => OPEN_BRACKET_TEST.test(word.Text))
      ? separateBracketedSyllables(originalSyllables) : null;
    if (!separated || !originalLead || (preserveStandalone && separated.lead.length === 0)) {
      if (pendingBackground.length > 0 && line.Lead) {
        content.push({ ...line, Background: [...pendingBackground, ...(line.Background ?? [])] });
        pendingBackground = [];
      } else {
        content.push(line);
      }
      continue;
    }
    changed = true;
    const { lead: leadSyllables, background: backgroundGroups } = separated;

    if (leadSyllables.length === 0) {
      // A fully bracketed line is often a backing phrase placed in a long gap
      // before the next lead. Attach it there without changing its timestamps.
      backgroundGroups[0].original = originalLead.original;
      pendingBackground.push(...(line.Background ?? []), ...backgroundGroups);
      continue;
    }

    content.push({
      ...line,
      Lead: {
        ...originalLead,
        Syllables: leadSyllables,
      },
      Background: [...pendingBackground, ...(line.Background ?? []), ...backgroundGroups],
    });
    pendingBackground = [];
  }

  if (pendingBackground.length > 0) {
    if (!content.some(line => line.Lead)) return lyrics;
    for (let index = content.length - 1; index >= 0; index--) {
      const lastVocal = content[index];
      if (!lastVocal.Lead) continue;
      content[index] = { ...lastVocal, Background: [...(lastVocal.Background ?? []), ...pendingBackground] };
      break;
    }
  }

  return changed ? { ...lyrics, Content: content } : lyrics;
}

export function RepairAppleMusicWordSync(lyrics: any) {
  if (!hasAppleWordSyncRepairs(lyrics)) {
    return lyrics;
  }

  const bracketProcessedLyrics = ExtractBracketBackgroundVocals(lyrics);
  let didSplit = false;
  const content = (bracketProcessedLyrics.Content as SyllableLyricsEntry[]).map((line) => {
    if (line.Type !== undefined && line.Type !== "Vocal") return line;

    const lead = line.Lead;
    const splitLead = lead ? splitAppleSyllables(lead.Syllables ?? []) : null;
    const background = line.Background?.map((entry) => {
      const splitBackground = splitAppleSyllables(entry.Syllables ?? []);
      didSplit ||= splitBackground.didSplit;
      return splitBackground.didSplit
        ? { ...entry, Syllables: splitBackground.syllables }
        : entry;
    });

    if (splitLead) didSplit ||= splitLead.didSplit;
    if (!splitLead?.didSplit && !background?.some((entry, index) => entry !== line.Background?.[index])) {
      return line;
    }

    return {
      ...line,
      ...(splitLead?.didSplit
        ? { Lead: { ...lead, Syllables: splitLead.syllables } }
        : {}),
      ...(background ? { Background: background } : {}),
    };
  });

  return didSplit
    ? { ...bracketProcessedLyrics, Content: content }
    : bracketProcessedLyrics;
}
