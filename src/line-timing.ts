// Timing engine from Lyssna Lyrics Legacy, revision c3e02aa. Authored by iPixelGalaxy.
import { getBestAudioBoundary, getBestBoundaryAroundTarget, type AudioAnalysisData } from "./audio-boundaries";
import { collapseWhitespace } from "./whitespace";
import vocables from "./vocables.json";
import type { Line } from "./lyssna/types";
import { type createWordSplitter, getTextWeight, type WeightedWords } from "./word-segmentation";

// Timing estimates use fractional seconds. Keep the original line for
// metadata and convert to milliseconds only after all word boundaries are set.
export type LineTiming = { original: Line; start: number; end: number };

type SplitWords = ReturnType<typeof createWordSplitter>;

const SUSPICIOUS_LINE_END_EPSILON = 0.05;

function isVocableLikeLine(text: string, split: SplitWords): boolean {
  const normalized = collapseWhitespace(text);
  // Four or more words only qualify when the phrase has multiple
  // hyphens. Check that before creating a second, lowercase word list.
  if (normalized.indexOf("-") === normalized.lastIndexOf("-") && /(?: [^ ]*){3}/.test(normalized)) return false;
  const lower = normalized.toLowerCase();
  if (!/[a-z]/.test(lower)) return false;
  const { units: words } = split(lower);
  if (words.length === 0 || words.length > 5) return false;

  return words.every(word => vocables.includes(word.text.replace(/[^a-z]/g, "")));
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

function terminalPause(text: string) {
  const trimmed = text.trimEnd();
  return /[.!?]$/.test(trimmed) ? 0.12 : /[,;:]$/.test(trimmed) ? 0.07 : 0;
}

function getBaseSpokenLineDuration({ units, weights }: WeightedWords, pause: number) {
  if (!units.length) return 0.4;
  return Math.max(0.4, 0.18 + units.length * 0.16 + weights[weights.length - 1] * 0.045 + pause);
}

function getStaticGapDuration(pause: number, vocable: boolean, blanks: number) {
  const extraPause = pause === 0.12 ? 0.16 : pause ? 0.08 : 0;
  return 0.12 + extraPause + (vocable ? 0.04 : 0) + Math.min(blanks, 2) * 0.45;
}

function estimateCommaPauseDuration(
  text: string,
  lineStart: number,
  rawLineEnd: number,
  analysis?: AudioAnalysisData
): number {
  if (!analysis) return 0;

  const prefixes = commaPrefixes(text);
  if (!prefixes) return 0;

  const totalWeight = getTextWeight(text);
  let pause = 0;
  for (let index = 0; index < prefixes.length; index++) {
    const progress = Math.max(0.08, Math.min(0.92, getTextWeight(prefixes[index]) / totalWeight));
    const target = lineStart + (rawLineEnd - lineStart) * progress;
    const boundary = getBestAudioBoundary(analysis, lineStart, rawLineEnd, target, true);
    if (boundary === null) continue;

    // Only long lines reach this point. Allow more time at the last
    // comma, especially when it is near the end of the line.
    const last = index === prefixes.length - 1;
    const tolerance = !last ? 0.18 : progress >= 0.45 ? 0.42 : 0.34;
    if (Math.abs(boundary - target) <= tolerance) {
      pause += !last ? 0.1 : progress >= 0.45 ? 0.24 : 0.18;
    }
  }
  return pause;
}

export function getEffectiveLineEnd(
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
  const nextLineStart = lines[index + 1]?.start;
  if (nextLineStart === undefined || !Number.isFinite(nextLineStart) ||
      Math.abs(rawLineEnd - nextLineStart) > SUSPICIOUS_LINE_END_EPSILON) return rawLineEnd;

  const rawDuration = rawLineEnd - lineStart;
  const { text } = line.original;
  const base = getBaseSpokenLineDuration(split(text), terminalPause(text));
  // Pauses and backing or vocable multipliers only increase the threshold.
  if (rawDuration <= base * 1.6) return rawLineEnd;

  const isVocableLine = isVocableLikeLine(text, split);
  const pause = estimateCommaPauseDuration(text, lineStart, rawLineEnd, analysis);
  const predictedDuration = (base + pause) * (hasBackgroundSegments ? 1.2 : 1) * (isVocableLine ? 1.65 : 1);
  const suspiciousThreshold = (hasBackgroundSegments ? 1.95 : 1.6) * (isVocableLine ? 1.42 : 1);
  if (rawDuration <= predictedDuration * suspiciousThreshold) return rawLineEnd;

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

type WeightedLine = {
  original: Line;
  weight: number;
  minimum: number;
  gap: number;
  minimumGap: number;
  preferPause: boolean;
};

function nextNonemptyLine(lines: Line[], index: number) {
  while (index < lines.length && !lines[index].text?.trim()) index++;
  return index;
}

function validDuration(value?: number) {
  return value && Number.isFinite(value) && value > 0 ? value : 0;
}

function getStaticLyricsTimingWindow(
  trackDuration: number,
  totalWeight: number,
  analysis?: AudioAnalysisData | null,
  leadingBlankLines = 0
): { start: number; end: number } | null {
  const extraDuration = Math.max(0, trackDuration - totalWeight);
  const leading = Math.min(leadingBlankLines, 3);
  // Tracks are at least 8 seconds here. Intro and outro consume at most
  // 16% and 18%, leaving at least 5.28 seconds before audio snapping.
  const introCap = Math.min(trackDuration * 0.16, 3.1 + leading * 0.55);
  const intro = Math.min(0.18 + leading * 0.7 + extraDuration * 0.05, introCap);
  const outro = Math.min(Math.max(0.45 + extraDuration * 0.28, 0.55), 10, trackDuration * 0.18);
  const finish = trackDuration - outro;
  if (!analysis) return { start: intro, end: finish };

  const start = getBestBoundaryAroundTarget(
    analysis, intro, Math.max(0, intro - 0.35), intro + 0.8 + Math.min(leading, 2) * 0.25
  ) ?? intro;
  const end = getBestBoundaryAroundTarget(
    analysis, finish, finish - 1.6, Math.min(trackDuration, finish + 1.8), true
  ) ?? finish;

  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 4) {
    return null;
  }

  return { start, end };
}

export function estimateLineTiming(
  lines: Line[],
  split: SplitWords,
  analysis?: AudioAnalysisData,
  fallbackDurationSeconds?: number
): LineTiming[] | null {
  const duration = validDuration(analysis?.track?.duration) || validDuration(fallbackDurationSeconds);
  if (duration < 8) return null;

  const prepared: WeightedLine[] = [];
  const first = nextNonemptyLine(lines, 0);
  // Keep the sums separate. Floating point rounding can change which
  // boundary wins when two beats are equally far from the target.
  let spoken = 0;
  let gaps = 0;
  for (let index = first; index < lines.length;) {
    const original = lines[index];
    const next = nextNonemptyLine(lines, index + 1);
    const blanks = next - index - 1;
    const { text } = original;
    const words = split(text);
    const vocable = isVocableLikeLine(text, split);
    const pause = terminalPause(text);
    const base = getBaseSpokenLineDuration(words, pause) + getStaticCommaWeight(text);
    const weight = vocable ? base * 1.2 : base;
    const gap = next === lines.length ? 0 : getStaticGapDuration(pause, vocable, blanks);
    spoken += weight;
    gaps += gap;
    prepared.push({
      original, weight, gap,
      minimum: Math.max(0.34, words.units.length * 0.09),
      minimumGap: blanks ? 0.16 : 0.06,
      preferPause: pause > 0,
    });
    index = next;
  }

  const total = spoken + gaps;
  if (!total) return null;
  const window = getStaticLyricsTimingWindow(duration, total, analysis, first);
  if (!window) return null;

  const { start, end } = window;
  const scale = (end - start) / total;
  const timed: LineTiming[] = [];
  let cursor = start;
  for (let index = 0; index < prepared.length; index++) {
    const line = prepared[index];
    const { minimum, gap, minimumGap, preferPause } = line;
    const target = gap ? Math.min(end, cursor + Math.max(minimum, line.weight * scale)) : end;
    const lineStart = index ? cursor : getBestBoundaryAroundTarget(
      analysis, cursor, Math.max(0, cursor - 0.25), Math.min(end - minimum, cursor + 0.65)
    ) ?? cursor;
    const snapped = getBestAudioBoundary(
      analysis, lineStart, Math.min(end, target + (preferPause ? 0.75 : 0.5)), target, preferPause
    ) ?? target;
    const lineEnd = Math.max(lineStart + minimum, Math.min(snapped, end));
    timed.push({ original: line.original, start: lineStart, end: lineEnd });

    // Only the final row has no gap.
    if (!gap) break;
    const earliest = lineEnd + minimumGap;
    const next = Math.min(end, lineEnd + Math.max(minimumGap, gap * scale));
    cursor = Math.max(earliest, getBestBoundaryAroundTarget(
      analysis, next, earliest, Math.min(end, next + 0.8), true
    ) ?? next);
  }
  return timed;
}
