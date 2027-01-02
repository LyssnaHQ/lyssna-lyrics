import { minimumShoulderMs, recordingProbeMs } from "./recording-alignment";

type Interval = { start: number; end: number };
export type BlockGap = Interval & { rate: number; phase: number; blockFrames: number };

export function wholeBlocks(first: number, last: number, blockFrames: number) {
  return first % blockFrames === 0 && last % blockFrames === 0;
}

export function repeatedBlocks(gaps: BlockGap[], first: number, last: number, origin: number, rate: number, blockFrames: number) {
  if (!wholeBlocks(first, last, blockFrames)) return false;
  const start = (first + origin) * 1000 / rate;
  const end = (last + origin) * 1000 / rate;
  return gaps.some(gap => start < gap.end && gap.start < end);
}

// Whole-second rewinds can align a repeating dropout with exactly the
// same samples. A genuine rest stays put when we move the block boundary.
// Include nearby gaps that the same pass will replay.
export function verificationSeek(gaps: BlockGap[], gap: Interval, to: number, position: number, attempt: number) {
  const block = gaps.find(item => item.start < gap.end && gap.start < item.end) ??
    gaps.find(item => item.start >= gap.end && item.end <= position);
  if (!block) return to;

  // On short openings keep enough audio for a stereo comparison.
  // Restore the full lead on later attempts if the first was too short.
  const start = Math.min(block.start, gap.start);
  if (start < 2 || (attempt && start <= recordingProbeMs)) return to;
  const shoulder = start >= recordingProbeMs ? recordingProbeMs : minimumShoulderMs;
  const windowMs = 80;
  const early = to < windowMs;
  // Preserve a varied opening target while choosing a safe block phase.
  const limit = early ? Math.max(1, Math.min(to || windowMs, start - shoulder)) : to;
  const min = early ? 1 : to - windowMs;

  // Prefer coarse positions that survive a player rounding the seek.
  // Try finer increments when every candidate hits the same boundary.
  for (const step of [20, 10, 5, 1]) {
    let best = 0;
    for (let ms = Math.floor(limit / step) * step; ms >= min; ms -= step) {
      const frame = Math.round(ms * block.rate / 1000);
      const offset = Math.abs(frame - block.phase) % block.blockFrames;
      const distance = Math.min(offset, block.blockFrames - offset);
      if (distance > best) { best = distance; to = ms; }
    }
    if (best > 1) break;
  }
  return to;
}
