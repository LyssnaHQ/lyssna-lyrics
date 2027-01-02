import type { RecordingGap } from "./captured-replay";
import { minimumShoulderMs, recordingProbeMs, recordingSearchMs, type GapRecovery } from "./recording-alignment";
import { songStartMs } from "./recording-clock";
import type { BlockGap } from "./recording-blocks";

export const maxGapRetries = 3;
export const maxTrackRetries = 12;
export const retryLeadMs = 65;
export const urgentTailMs = 2000;
// After the ordinary retries, first survey a wider contiguous section, then
// repeat a wider survey so two independent takes can confirm its boundaries.
const recoveryReachMs = [10_000, 30_000, 30_000];
const openingReachMs = 1000;
const seekShiftsMs = [0, 53, 127];
export const maxGapAttempts = maxGapRetries + recoveryReachMs.length;

export type RecordingTrack = {
  uri: string;
  trackNumber: number;
  duration: number;
  complete?: boolean;
  hasAudio?: boolean;
  advancing?: boolean;
  attempts: (RecordingGap & { survey?: GapRecovery })[];
  unavailableCount: number;
  missingFrames: number;
  blockGaps?: BlockGap[];
  lastPosition?: number;
  retryAt?: number;
  resumeCheck?: number;
};

export type Interruption = {
  start: number; end: number; suspect: boolean;
  rate: number; latencyMs: number; blockOrigin?: number; blockFrames: number;
};

// Whole seconds land on identical capture block boundaries at 48 kHz.
// Keep the first seek and leave enough lead for alignment on short openings.
export function gapSeek(gap: RecordingGap, duration: number, attempt: number, base: number,
  recovery: GapRecovery | undefined, avoidZero = false, previous?: GapRecovery) {
  // Reproduce the placement of a usable repair before trying another
  // offset. The audio still needs an independent alignment and comparison.
  if (recovery?.confirmSeekMs !== undefined) return recovery.confirmSeekMs;
  if (recovery?.reachMs) {
    const target = Math.max(0, gap.start - recovery.reachMs);
    // A rewind to zero can reproduce a startup mute on every pass.
    // Repeat the same positive target for comparable independent takes.
    const missedZero = previous?.target?.seekMs === 0 && previous.target.checked?.unmatched;
    if ((avoidZero || missedZero) && !target)
      return seekShiftsMs.findLast(ms => gap.start >= ms + 2 * recordingSearchMs) ?? 0;
    if (attempt >= maxGapRetries) {
      const shift = seekShiftsMs[(attempt - maxGapRetries) % seekShiftsMs.length];
      return target >= shift ? target - shift : 0;
    }
  }
  if (!attempt || gap.end >= duration || gap.end - gap.start > recordingSearchMs) return base;
  const shift = seekShiftsMs[attempt % seekShiftsMs.length];
  if (base >= songStartMs + shift) return base - shift;
  return base === 0 && gap.start >= 2 * recordingSearchMs + shift ? shift : base;
}

export function gapRecovery(attempt: number, gap: RecordingGap, duration: number,
  gaps?: RecordingGap[], previous?: GapRecovery): GapRecovery | undefined {
  if (gaps && gap.start >= recordingProbeMs && gap.end - gap.start <= recordingSearchMs &&
      gap.end + recordingProbeMs <= duration) {
    // Keep the successful search extent for independent confirmation.
    // Do not carry the completed check itself into the next transaction.
    if (previous?.target?.checked?.needsSecondPass &&
        (previous.reachMs || previous.confirmSeekMs === undefined))
      return { reachMs: previous.reachMs, confirmSeekMs: previous.target.seekMs };
    if (attempt < maxGapRetries && gap.end - gap.start <= recordingProbeMs) {
      // Short islands can leave neither gap enough audio to match on its
      // own. Survey both on the first seek, within the normal rewind lead.
      const nearby = gaps.some(other => other !== gap && other.end < duration &&
        other.start <= gap.end + 2 * recordingSearchMs && gap.start <= other.end + 2 * recordingSearchMs);
      if (gap.start <= openingReachMs || nearby)
        return { reachMs: openingReachMs * (nearby ? attempt + 1 : 1) };
    }
    // A neighboring gap can close while this retry is playing. Preserve
    // the ordinary two-sided check and remember its placement too, so a
    // usable short repair does not restart with a different 10 s window.
    if (attempt < maxGapRetries) return {};
    // A short confirmation uses an attempt. If it failed, still start
    // with the shortest wide search instead of skipping ahead to 30 s.
    if (previous && !previous.reachMs) return { reachMs: recoveryReachMs[0] };
    // Change start position after a completed miss from zero. If even
    // the longest survey missed, try the shorter lead at a new offset.
    if (previous?.target?.seekMs === 0 && previous.target.checked?.unmatched &&
        (previous.reachMs ?? 0) >= recoveryReachMs[0] && gap.start >= 2 * recordingSearchMs + seekShiftsMs[1] &&
        gap.start <= recoveryReachMs[0]) return { reachMs: Math.max(openingReachMs, Math.ceil(gap.start)) };
    if (previous?.target?.checked?.unmatched && previous.reachMs === recoveryReachMs.at(-1))
      return { reachMs: recoveryReachMs[0] };
  }
  if (attempt < maxGapRetries) return;
  return { reachMs: recoveryReachMs[Math.min(attempt - maxGapRetries, recoveryReachMs.length - 1)] };
}

export function retryPlan(track: RecordingTrack, gap: RecordingGap) {
  // Count a shrinking internal gap once per seek. A moving recording
  // frontier and disjoint dropouts each get their own attempts.
  let stage = 0, count = 0, needsSecondPass = false, avoidZero = false;
  let survey: GapRecovery | undefined;
  for (const previous of track.attempts) {
    // Once a broad gap shrinks to a repairable seam, allow independent
    // confirmation passes. All seeks still count against the track cap.
    if (gap.end < track.duration && gap.end - gap.start <= recordingProbeMs &&
        previous.end - previous.start > recordingSearchMs) continue;
    const checked = previous.survey?.target?.checked;
    if (previous.start < gap.end && gap.start < previous.end &&
        (previous.end < track.duration || Math.abs(previous.start - gap.start) < 250)) {
      count++;
      stage++;
      const same = previous.start === gap.start && previous.end === gap.end;
      survey = same ? previous.survey : undefined;
      needsSecondPass = !!checked?.needsSecondPass && same;
      if (same && checked?.openingMute) avoidZero = true;
    } else if (checked && previous.survey?.reachMs && checked.startMs <= gap.start && checked.endMs >= gap.end) {
      // A neighboring hole already reached the wide comparison with
      // this one. Restarting ordinary probes would split the group again.
      stage = Math.max(stage, maxGapRetries);
    }
  }
  // A first observation at the limit still needs an independent replay.
  // Allow just one, inside the existing per-track cap.
  return { stage, count, avoidZero, survey, available: stage < maxGapAttempts || (stage === maxGapAttempts && needsSecondPass) };
}

// Charge only the observed interval, even when the rest of the
// unwritten tail still appears as one large gap in storage.
export function interruptedRange(track: RecordingTrack, gaps: RecordingGap[], observed: Interruption[],
  available: (gap: RecordingGap) => boolean) {
  let spent: RecordingGap | undefined;
  // A short track can reach its ending before the first save.
  if (!track.hasAudio && !gaps.length)
    gaps = [{ start: 0, end: track.duration, ending: true, seek: Math.max(0, track.duration - 3000) }];
  for (const { start, end } of observed) {
    for (const gap of gaps) {
      if (gap.start >= end) break;
      if (gap.end <= start) continue;
      const lost = { ...gap, start: Math.max(start, gap.start), end: Math.min(end, gap.end) };
      if (available(lost)) return [lost];
      spent ??= lost;
    }
  }
  return spent ? [spent] : [];
}

// Before rewinding, capture enough audio on the far side of any
// possible rest for the next pass to compare both stereo channels.
export function verificationPosition(track: RecordingTrack, observed: Interruption[], checkMs: number, resumeAt?: number) {
  const first = observed[0];
  const end = observed.reduce((latest, gap) => Math.max(latest, gap.end), first.end);
  const signal = end + first.latencyMs;
  const { duration } = track;
  const quick = checkMs < 15;

  // A fast local check leaves time for adjacent dropouts to arrive.
  // A slower check needs a head start, while keeping the comparison
  // window intact. Only a single rest near the end can use a short probe.
  let through = signal + recordingSearchMs + recordingProbeMs;
  if (!quick) {
    const grouped = end > first.end || track.blockGaps?.some(block =>
      block.end <= first.start && first.start - block.end < recordingProbeMs);
    const shoulder = grouped ? recordingProbeMs : Math.max(minimumShoulderMs, duration - recordingSearchMs - end + 1);
    through = Math.min(signal + 320, Math.max(signal + Math.min(shoulder, recordingProbeMs), duration - 320));
  }
  if (resumeAt !== undefined) {
    const latest = duration - (quick ? 180 : 320);
    through = Math.max(through, Math.min(resumeAt + 2 * recordingProbeMs, latest));
  }
  // A second dropout can finish exactly at the usual deadline. Keep
  // a minimum right shoulder when the device can still answer in time.
  const latest = duration - retryLeadMs;
  if (quick && signal + minimumShoulderMs < duration - retryLeadMs / 2)
    return Math.min(through, Math.max(latest, signal + minimumShoulderMs));
  return Math.min(through, latest);
}
