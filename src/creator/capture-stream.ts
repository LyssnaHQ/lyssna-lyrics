import { listen } from "../listen";
import { queueCaptureBatch, trimMuteStart, type ReplayBatch } from "./capture-batches";
import { defaultBlockFrames, dropoutLimits, preferredBlockFrames } from "./recording-alignment";

// Older Spotify clients have a fixed 128-frame quantum. Only request a
// smaller one when we can also read back the size used by this context.
export function captureContext(Context: typeof AudioContext, sampleRate?: number) {
  const options = { sampleRate, renderSizeHint: preferredBlockFrames };
  if ("renderQuantumSize" in Context.prototype) {
    try { return new Context(options); }
    catch { /* Some embedded clients reject custom render sizes. */ }
  }
  return new Context({ sampleRate });
}

export function captureBlockFrames(context: AudioContext) {
  return (context as AudioContext & { renderQuantumSize?: number }).renderQuantumSize || defaultBlockFrames;
}

// A track can mute and unmute inside one worklet packet. Use render
// frames so delayed messages and pause pre-roll see the same holes.
export function captureStream(track: MediaStreamTrack, context: AudioContext, prerollMs: number,
  resumed: (first: number, last: number) => void) {
  const rate = context.sampleRate;
  const bounds = dropoutLimits(rate, captureBlockFrames(context));
  const preroll = Math.ceil(prerollMs * rate / 1000);
  const mutes: { start: number; end: number; limit: number }[] = [];
  let muted = false;
  let last = 0;

  function clock(event?: Event) {
    const time = context.currentTime;
    if (muted !== track.muted) {
      muted = track.muted;
      // When an event was missed, exclude the uncertain start too.
      if (muted) mutes.push({ start: Math.round((event ? time : last) * rate), end: Infinity, limit: Infinity });
      else {
        const mute = mutes.at(-1)!;
        mute.end = Math.round(time * rate);
        mute.limit = mute.end + bounds.limit;
        resumed(mute.start, mute.end);
      }
    }
    last = time;
    return time * 1000;
  }

  function queue(pending: ReplayBatch[], data: ReplayBatch, inspect?: (samples: Float32Array) => void) {
    if (mutes.length) return split(pending, data, inspect);
    inspect?.(data.samples);
    return queueCaptureBatch(pending, data, bounds);
  }

  function split(pending: ReplayBatch[], data: ReplayBatch, inspect?: (samples: Float32Array) => void) {
    const { firstFrame, samples } = data;
    while (mutes.length && mutes[0].end <= firstFrame - preroll) mutes.shift();
    const end = firstFrame + samples.length / 2;
    let from = firstFrame;
    let gap = false;
    for (const mute of mutes) {
      if (mute.start >= end) break;
      if (mute.end < from || mute.start >= mute.end) continue;
      if (mute.start > from) keep(mute.start);
      if (mute.start >= firstFrame) trimMuteStart(pending, mute.start, bounds.limit);
      gap = true;
      from = mute.end;
      // Unmuting may precede the first good samples by a render block.
      const limit = Math.min(end, mute.limit);
      while (from < limit) {
        const at = (from - firstFrame) * 2;
        if (samples[at] !== 0 || samples[at + 1] !== 0) break;
        from++;
      }
      mute.end = from;
      if (from >= end) return true;
    }
    return keep(end) || gap;

    function keep(to: number) {
      const part = from === firstFrame && to === end ? data : {
        id: data.id, firstFrame: from, samples: samples.subarray((from - firstFrame) * 2, (to - firstFrame) * 2),
      };
      inspect?.(part.samples);
      return queueCaptureBatch(pending, part, bounds);
    }
  }

  function watch() {
    const mute = listen(track, "mute", clock);
    const unmute = listen(track, "unmute", clock);
    return () => { mute(); unmute(); };
  }

  return { clock, queue, watch, bounds };
}
