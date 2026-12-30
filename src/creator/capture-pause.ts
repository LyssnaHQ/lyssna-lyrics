import { hasSignal, signalEnd, type DropoutBounds, type ReplayBatch } from "./capture-batches";
import { pcm24Scale } from "./pcm24";

// The old take may still be draining when playback resumes. Share its
// evidence with the new take, even across a pause shorter than the delay.
export type CapturePause = {
  uri: string;
  ms: number;
  transportRevision: number;
  leadFrames: number; // Quiet opening still included in the recording.
  early: number; // Earlier cutoff based on the reported input delay.
  extra?: number; // Signed correction to both sides of the pause.
  signal?: boolean; // False only for confirmed silence before the pause.
  cut?: number; // First missing song frame before the pause.
  through?: number; // Render frames checked since resuming.
  checked?: boolean;
  after?: number; // First good render frame after the interruption.
};

function hasSampleAt(pending: ReplayBatch[], frame: number) {
  for (let n = pending.length - 1; n >= 0; n--) {
    const { samples, firstFrame } = pending[n];
    if (firstFrame > frame) continue;
    const i = (frame - firstFrame) * 2;
    if (i < samples.length) return samples[i] !== 0 || samples[i + 1] !== 0;
    return;
  }
}

// A loss can start in the last block before the pause. Stop at its
// leading edge even when only part of the block precedes the cutoff.
export function closePause(pause: CapturePause, pending: ReplayBatch[], first: number, end: number,
  origin: number, bounds: DropoutBounds, previous?: CapturePause) {
  let cursor = end;
  if (pause.leadFrames > 0) {
    // Distinguish an intentional quiet intro from extra input latency.
    // Only extend the old take if its signal ends at the later boundary.
    const early = end + pause.early;
    const late = end + pause.leadFrames;
    const beyond = hasSampleAt(pending, late);
    if (beyond || hasSampleAt(pending, early) === false) cursor = early;
    else if (beyond === false && hasSampleAt(pending, late - 1)) {
      pause.extra = pause.leadFrames;
      end = cursor = late;
    }
  }
  for (let n = pending.length - 1; n >= 0; n--) {
    const batch = pending[n];
    if (batch.firstFrame >= cursor) continue;
    if (batch.firstFrame + batch.samples.length / 2 < cursor) break;
    const i = signalEnd(batch, bounds.blockLimit * 2, (cursor - batch.firstFrame) * 2);
    cursor = batch.firstFrame + i / 2;
    if (cursor <= first && first < end && previous?.signal) {
      // No sound between two pauses. Keep the interruption open
      // until we get the first trustworthy samples after both.
      pause.cut = previous.cut ?? first + origin;
      pause.signal = true;
      return first;
    }
    if (end - cursor > bounds.blockLimit || cursor <= first) break;
    if (!i) continue;
    const signal = hasSignal(batch.samples, i - bounds.shoulder * 2, i, bounds.edge / pcm24Scale);
    if (pause.early && cursor === end + pause.early && signal && !pause.extra) {
      pause.extra = pause.early;
      pause.signal = true;
      return cursor;
    }
    if (signal && cursor < end && cursor % bounds.minimum === 0) {
      pause.cut = cursor + origin;
      pause.signal = true;
      return cursor;
    }
    if (signal && end - cursor < bounds.shoulder) pause.signal = true;
    break;
  }
  if (end - cursor >= bounds.shoulder) pause.signal = false;
  return end;
}

// Pre-roll includes the intentional silence of the pause. Count only
// uninterrupted stereo zeros after the player's confirmed resume point.
export function resumeGap(pause: CapturePause, batch: ReplayBatch, first: number,
  zero: ReplayBatch | undefined, bounds: DropoutBounds) {
  const { firstFrame, samples } = batch;
  const end = firstFrame + samples.length / 2;
  if (end <= first) return;
  pause.checked = true;
  if (firstFrame > first && pause.through !== firstFrame) return;
  let i = Math.max(0, first - firstFrame) * 2;
  while (i < samples.length && samples[i] === 0 && samples[i + 1] === 0) i += 2;
  const at = firstFrame + i / 2;
  if (at - first > bounds.blockLimit) return;
  if (i === samples.length) {
    pause.through = end;
    pause.checked = false;
    return;
  }
  if (pause.cut === undefined) {
    // Ordinary within-take detection may have caught this one already.
    if (zero && zero.firstFrame <= first && zero.firstFrame + zero.samples.length / 2 === at) return;
    if (at - first < bounds.minimum || at % bounds.minimum ||
        !hasSignal(samples, i, i + bounds.shoulder * 2, bounds.edge / pcm24Scale)) return;
  }
  pause.after = at;
  return at;
}
