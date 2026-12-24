import { pcm24Scale } from "./pcm24";
type AudioBatch = { firstFrame: number; samples: Float32Array; suspect?: boolean };

export const openingConfirmationMs = 20;

type Opening = {
  origin: number;
  reason: string;
  firstSignal?: number;
  quietFrames?: number;
};

// The player reports an extrapolated position. It can advance consistently
// while still lagging the audio arriving at the worklet. Look for a single
// clean start in the buffered input before discarding negative song frames.
export function recordingOrigin(batches: AudioBatch[], from: number, clockOrigin: number, rate: number,
  searchMs: number, latencyMs: number): Opening {
  const frames = (ms: number) => Math.round(ms * rate / 1000);
  const nominal = -clockOrigin;
  const radius = frames(searchMs);
  // Require more uninterrupted digital silence than a short capture stall.
  const quiet = frames(80);
  const confirm = frames(openingConfirmationMs);
  const guard = frames(1);
  const first = Math.max(from, batches[0]?.firstFrame ?? from, nominal - radius - quiet);
  const last = nominal + radius + confirm;
  let cursor = first;
  let firstSignal: number | undefined;
  let active = 0;

  for (const batch of batches) {
    const start = Math.max(first, batch.firstFrame);
    const end = Math.min(last, batch.firstFrame + batch.samples.length / 2);
    if (end <= start) continue;
    if (start !== cursor || batch.suspect) return { origin: clockOrigin, reason: "interrupted" };
    for (let frame = start; frame < end; frame++) {
      const at = (frame - batch.firstFrame) * 2;
      // Use the stored precision, including very quiet fade-ins. The louder
      // threshold used to check for live playback would cut off the intro.
      const signal = Math.round(batch.samples[at] * pcm24Scale) !== 0 ||
        Math.round(batch.samples[at + 1] * pcm24Scale) !== 0;
      if (signal) {
        firstSignal ??= frame;
        active++;
      }
      if (firstSignal === undefined || frame + 1 < firstSignal + confirm) continue;
      const quietFrames = firstSignal - first;
      const evidence = { firstSignal, quietFrames };
      if (quietFrames < quiet || firstSignal < nominal - radius)
        return { ...evidence, origin: clockOrigin, reason: "no-quiet-lead" };
      if (active < confirm * .75)
        return { ...evidence, origin: clockOrigin, reason: "sparse-signal" };
      // A delayed onset may be intentional. Only remove digital zeros
      // within the estimated capture delay. Keep longer lead-ins intact.
      if (firstSignal > nominal + Math.min(confirm, frames(latencyMs)))
        return { ...evidence, origin: clockOrigin, reason: "delayed-onset" };
      return { ...evidence, origin: guard - firstSignal, reason: "buffered-start" };
    }
    cursor = end;
  }
  return { origin: clockOrigin, reason: cursor < last ? "short-buffer" : "quiet-intro", firstSignal };
}
