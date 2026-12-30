import { logDiagnostic } from "../diagnostics";
import type { ReplayBatch } from "./capture-batches";
import { openingConfirmationMs, recordingOrigin } from "./recording-origin";

export type TakeClock = {
  id: number; duration: number; from: number; pending: ReplayBatch[];
  opening: boolean; confirmLead?: boolean; latencyMs?: number;
  earlyOffset?: number; origin?: number; offsets: number[]; sampledAt: number;
  clockStart?: number; initialSpreadMs?: number; initialOriginFrame?: number;
};

export const maxLatencyMs = 125;
export const songStartMs = 200;
const clockSamples = 9;
const stableSpreadMs = 8;
const clockTimeoutMs = 600;

// Application sharing reports the input buffer. The worklet runs on the
// context render clock, which has its own processing buffer. Speaker latency
// is downstream of the loopback and is not added to the input estimate.
function captureDelayMs(context: AudioContext, reported: number | undefined, now: number) {
  const processing = Math.max(0, (context.baseLatency || 0) * 1000);
  if (reported && reported > 0 && reported * 1000 <= maxLatencyMs)
    return Math.min(maxLatencyMs, reported * 1000 + processing);
  const stamp = context.getOutputTimestamp?.();
  if (stamp?.performanceTime && stamp.contextTime && Math.abs(now - stamp.performanceTime) < 250) {
    const delay = (context.currentTime - stamp.contextTime) * 1000 - (now - stamp.performanceTime);
    if (delay > 0 && delay <= maxLatencyMs) return delay;
  }
  return Math.min(maxLatencyMs, processing);
}

export function estimateOrigin({ offsets }: TakeClock): number | undefined {
  if (offsets.length < 2) return offsets[0];
  const ordered = [...offsets].sort((a, b) => a - b);
  return ordered[Math.floor(ordered.length / 2)];
}

// Each take maps the audio context's render frames to song frames using
// one origin. Keep an opening delay adjustment only across the same
// song's pauses and automatic rewinds.
export function recordingClock(context: AudioContext, reported?: number) {
  const sampleRate = context.sampleRate;
  const toFrame = (ms: number) => Math.round(ms * sampleRate / 1000);
  const delay = (now: number) => captureDelayMs(context, reported, now);
  let correction = 0;
  let lead = 0;

  function sample(take: TakeClock, ms: number, audioMs: number, now: number) {
    // At the duration limit the player clock stops while the render
    // clock drains. Keep the last offsets from moving audio.
    const position = toFrame(ms);
    const end = toFrame(take.duration);
    if (position >= end) {
      // A seek into the last buffer can end before sampling starts.
      // Without a live reading, place its first frame beyond the end.
      if (!take.offsets.length) take.opening = false;
      take.origin = estimateOrigin(take) ?? take.earlyOffset ?? end - take.from;
      return;
    }
    if (audioMs - take.sampledAt < 15) return;
    const latencyMs = Math.min(maxLatencyMs, Math.max(0, delay(now) - correction * 1000 / sampleRate));
    take.latencyMs = latencyMs;
    // Round latency independently. Negative half-frame ties can move
    // the whole take a frame late.
    const audio = toFrame(audioMs);
    const offset = position - audio - toFrame(latencyMs);
    if (audio < take.from) {
      take.earlyOffset = offset;
      return;
    }
    take.clockStart ??= audioMs;
    take.sampledAt = audioMs;
    const offsets = take.offsets;
    offsets.push(offset);
    if (offsets.length < clockSamples) return;
    if (offsets.length > clockSamples) offsets.shift();

    // Spotify can hold its position at startup and catch up in a jump.
    const spreadMs = (Math.max(...offsets) - Math.min(...offsets)) * 1000 / sampleRate;
    const elapsedMs = audioMs - take.clockStart;
    const firstEstimate = take.initialOriginFrame === undefined;
    take.initialSpreadMs ??= spreadMs;
    take.initialOriginFrame ??= estimateOrigin(take);
    if ((ms < songStartMs || spreadMs > stableSpreadMs) && elapsedMs < clockTimeoutMs) return;
    take.origin = firstEstimate ? take.initialOriginFrame : estimateOrigin(take);
    logDiagnostic?.("creator", "capture-v4-clock", {
      pass: take.id, opening: take.opening, latencyMs, positionMs: ms, originFrame: take.origin, sampleRate, spreadMs, elapsedMs,
      initialSpreadMs: take.initialSpreadMs, initialOriginFrame: take.initialOriginFrame,
    });
  }

  function alignOpening(take: TakeClock, clockOrigin: number, current: boolean, retry: boolean) {
    const opening = recordingOrigin(take.pending, take.from, clockOrigin, sampleRate, maxLatencyMs, take.latencyMs ?? 0);
    take.origin = opening.origin;
    take.opening = false;
    if (current) {
      correction = opening.origin - clockOrigin;
      lead = 0;
      // Silence between the estimated start and the first sound could
      // be an intentional rest. A pause can supply a second observation.
      if (retry && opening.firstSignal !== undefined &&
          (opening.reason === "buffered-start" || opening.reason === "no-quiet-lead")) {
        const frames = opening.firstSignal + opening.origin;
        if (frames > 0 && frames <= toFrame(openingConfirmationMs)) {
          lead = frames;
          take.confirmLead = true;
        }
      }
    }
    logDiagnostic?.("creator", "capture-v4-opening", {
      pass: take.id, reason: opening.reason, sampleRate, clockOrigin, originFrame: opening.origin,
      correctionMs: (opening.origin - clockOrigin) * 1000 / sampleRate,
      firstSignalMs: opening.firstSignal === undefined ? undefined : (opening.firstSignal + clockOrigin) * 1000 / sampleRate,
      quietFrames: opening.quietFrames, bufferedFromMs: (take.pending[0].firstFrame + clockOrigin) * 1000 / sampleRate,
    });
  }

  // A very short pause can leave the old window draining after the
  // new clock starts. Adjust both takes before either reaches storage.
  function confirm(change: number, next?: TakeClock) {
    correction -= change;
    lead = 0;
    if (!next) return;
    for (let i = 0; i < next.offsets.length; i++) next.offsets[i] -= change;
    if (next.earlyOffset !== undefined) next.earlyOffset -= change;
    if (next.origin !== undefined) next.origin -= change;
    if (next.initialOriginFrame !== undefined) next.initialOriginFrame -= change;
    if (next.latencyMs !== undefined) next.latencyMs += change * 1000 / sampleRate;
  }

  return {
    toFrame, delay, sample, alignOpening, confirm,
    pause: () => ({ leadFrames: lead, early: Math.min(0, correction) }),
    reset() { lead = correction = 0; },
  };
}
