import { clamp01 } from "./unit-interval";

export type TimeInterval = { start: number; duration: number };
export type AudioAnalysisData = {
  track?: { duration?: number };
  beats: TimeInterval[];
  segments: (TimeInterval & { loudness_max: number; loudness_end?: number; loudness_start?: number })[];
};

/** Find the first inclusive end in Spotify's chronological interval lists. */
function firstIntervalEndingAtOrAfter(intervals: TimeInterval[], time: number): number {
  let low = 0;
  let high = intervals.length;
  while (low < high) {
    const middle = low + ((high - low) >>> 1);
    const interval = intervals[middle];
    if (interval.start + interval.duration < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

function pauseStrengthAt(
  segments: AudioAnalysisData["segments"],
  boundaryTime: number,
  currentSegmentIndex: number
): number {
  const currentSegment = segments[currentSegmentIndex];
  if (!currentSegment || boundaryTime < currentSegment.start) {
    return 0;
  }

  // A quieter edge has a lower loudness. Zero dB also gives the
  // original zero score for missing or NaN values.
  const next = segments[currentSegmentIndex + 1];
  const end = (currentSegment.loudness_end ?? currentSegment.loudness_max) || 0;
  const start = (next?.loudness_start ?? next?.loudness_max) || 0;
  return clamp01((-Math.min(end, start) - 10) / 25);
}

export function getBestBoundaryAroundTarget(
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

export function getBestAudioBoundary(
  analysis: AudioAnalysisData | null | undefined,
  lineStart: number,
  rawLineEnd: number,
  targetLineEnd: number,
  preferPauseBoundaries: boolean = false
): number | null {
  if (!analysis || rawLineEnd - 0.08 <= lineStart + 0.12) return null;

  // A usable boundary is at most 0.42 s away. Allow for the largest
  // penalty on that point and the largest bonus on a competitor.
  // Round up 0.42 + 0.30 + 0.16 for pauses and 0.42 + 0.18 + 0.08 otherwise.
  const radius = preferPauseBoundaries ? 0.9 : 0.7;
  const minBoundary = Math.max(lineStart + 0.12, targetLineEnd - radius);
  const maxBoundary = Math.min(rawLineEnd - 0.08, targetLineEnd + radius);
  if (maxBoundary < minBoundary) return null;

  const maxPauseBias = preferPauseBoundaries ? 0.16 : 0.08;
  const minBeatPenalty = (preferPauseBoundaries ? 0.3 : 0.1) - maxPauseBias;
  let bestBoundary: number | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  function considerBoundary(boundaryTime: number, penalty: number, pauseStrength: number) {
    const pauseBias = pauseStrength * maxPauseBias;
    const score = Math.abs(boundaryTime - targetLineEnd) + (penalty - pauseBias);
    if (score < bestScore) {
      bestScore = score;
      bestBoundary = boundaryTime;
    }
  }

  const { segments, beats } = analysis;
  let segmentIndex = firstIntervalEndingAtOrAfter(segments, minBoundary);
  let previousEnd = -Infinity;
  for (let index = segmentIndex; index < segments.length; index++) {
    const segment = segments[index];
    const segmentEnd = segment.start + segment.duration;
    // After the target, even the maximum pause bonus may no longer win.
    if (segmentEnd > maxBoundary || segmentEnd - targetLineEnd - maxPauseBias >= bestScore) break;
    // Equal end times always use the first matching segment.
    if (segmentEnd === previousEnd) continue;
    previousEnd = segmentEnd;
    const pauseStrength = pauseStrengthAt(segments, segmentEnd, index);
    const penalty = pauseStrength >= 0.2 ? 0 : preferPauseBoundaries ? 0.22 : 0.08;
    considerBoundary(segmentEnd, penalty, pauseStrength);
  }

  // Segments win ties. Skip beats entirely if none can score lower.
  if (bestScore > minBeatPenalty) {
    // Both lists are chronological. Walk the local segments once for all
    // beats in this window, keeping the first segment on an exact tie.
    for (let index = firstIntervalEndingAtOrAfter(beats, minBoundary); index < beats.length; index++) {
      const beat = beats[index];
      const beatEnd = beat.start + beat.duration;
      if (beatEnd > maxBoundary || beatEnd - targetLineEnd + minBeatPenalty >= bestScore) break;
      while (segmentIndex < segments.length &&
          segments[segmentIndex].start + segments[segmentIndex].duration < beatEnd) segmentIndex++;
      const pauseStrength = pauseStrengthAt(segments, beatEnd, segmentIndex);
      const penalty = preferPauseBoundaries ? 0.3 : pauseStrength >= 0.2 ? 0.1 : 0.18;
      considerBoundary(beatEnd, penalty, pauseStrength);
    }
  }

  return bestBoundary !== null && Math.abs(bestBoundary - targetLineEnd) > 0.42 ? null : bestBoundary;
}
