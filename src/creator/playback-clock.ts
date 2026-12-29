const settleMs = 250;
const seekTimeoutMs = 800;
const seekToleranceMs = 75;
const maxPauseRollbackMs = 350;

// Player samples can briefly report an older position after a transport
// change. Keep the editor on one timeline while that sample catches up.
export function createCreatorPlaybackClock() {
  // All readers finish using the previous sample before the next one is
  // stored. The source can be undefined even after a successful read.
  const last = { source: undefined as string | undefined, position: 0, raw: 0, time: 0, rate: 0 };
  let sampled = false;
  let settleUntil = 0;
  let seek: { source: string | undefined; position: number; time: number; expected: number; sampled: number; rate?: number } | undefined;
  let seekRevision = 0;
  let pause: { source: string; position: number; raw: number; confirmed?: number; nativeUntil?: number; inferred?: boolean; resumeAt?: number } | undefined;
  let resuming = false;
  let resumeFrame: number | undefined;

  function remember(source: string | undefined, position: number, raw: number, time: number, rate: number) {
    last.source = source;
    last.position = position;
    last.raw = raw;
    last.time = time;
    last.rate = rate;
    sampled = true;
  }

  const clock = {
    seekRevision: () => seekRevision,
    canSharePausedSample: () => sampled && !seek && last.rate === 0 &&
      (pause ? pause.confirmed !== undefined : last.position === last.raw),
    smoothingResume: () => resuming && !seek && !pause,
    holdingLatePause: () => !!pause?.inferred,
    holdPause(source: string, position: number, nativeUntil?: number) {
      // The marker can still be catching up from the previous resume. Compare
      // Spotify samples to each other when deciding whether the user sought.
      const raw = sampled && last.source === source && seek?.source !== source ? last.raw : position;
      pause = { source, position, raw, nativeUntil };
    },
    cancelNativePause() {
      if (pause?.nativeUntil !== undefined && pause.confirmed === undefined) pause = undefined;
    },
    noteResume(now: number) {
      if (pause) pause.resumeAt = now;
    },
    seek(source: string | undefined, position: number, time: number) {
      pause = undefined;
      resuming = false;
      seekRevision++;
      seek = { source, position, time, expected: position, sampled: time };
    },
    read(source: string | undefined, raw: number, now: number, rate: number, paused: boolean, at = now,
      transport?: "spotify" | "pausing", frame?: number) {
      let previous = sampled && last.source === source ? last : undefined;
      if (!previous || paused) resuming = false;
      if (!Number.isFinite(raw)) raw = previous?.raw ?? 0;
      const pending = seek?.source === source ? seek : undefined;
      // Some Spotify pauses arrive only as state updates. The stored paused
      // position can trail the last moving frame, then return to that frame
      // on resume. Keep the marker still without changing Spotify's position.
      if (transport === "spotify" && source && paused && !pause && !pending &&
          previous?.rate && now - previous.time <= settleMs) {
        const rollback = previous.position - raw;
        if (rollback > 0 && rollback <= maxPauseRollbackMs) {
          pause = { source, position: previous.position, raw: previous.raw, confirmed: raw, inferred: true };
        }
      }
      // Keep the editor at the input time through Spotify's pause acknowledgement.
      if (pause) {
        const advance = raw - (pause.confirmed ?? pause.raw);
        const nativePending = pause.nativeUntil !== undefined && now < pause.nativeUntil;
        const settlingSeek = pending && now - pending.time < seekTimeoutMs;
        const nearAnchor = advance >= -seekToleranceMs && advance <= settleMs;
        if (pause.source === source && (paused || transport === "pausing" || nativePending) &&
          (pause.confirmed === undefined ? !paused || nearAnchor || settlingSeek
            : paused && Math.abs(raw - pause.confirmed) < 1)) {
          if (paused && nearAnchor) {
            pause.confirmed ??= raw;
            if (pending) seek = undefined;
          } else if (pending) {
            pending.expected = pause.position;
            pending.sampled = now;
            pending.rate = 0;
          }
          remember(source, pause.position, raw, now, 0);
          return pause.position;
        }
        // The first playing sample includes time spent waiting for Spotify
        // to acknowledge resume. Only discount that time on forward moves.
        const wait = pause.resumeAt === undefined ? 0 : Math.max(0, now - pause.resumeAt);
        const played = wait <= seekTimeoutMs ? Math.min(wait, settleMs) : 0;
        resuming = !paused && pause.source === source && !!previous &&
          ((advance >= -300 && advance <= 300 + played) ||
           (pause.inferred === true && Math.abs(raw - pause.position) <= seekToleranceMs));
        pause = undefined;
        if (!resuming) previous = undefined;
      }
      let position = raw;
      if (pending) {
        const elapsed = now - pending.time;
        // Apply each interval's previous rate so resuming never counts paused time.
        pending.expected += Math.max(0, now - pending.sampled) * (pending.rate ?? rate);
        pending.sampled = now;
        pending.rate = paused ? 0 : rate;
        const expected = pending.expected;
        if (Math.abs(raw - pending.position) <= seekToleranceMs || Math.abs(raw - expected) <= seekToleranceMs) {
          position = elapsed < settleMs ? expected : raw;
          settleUntil = now + settleMs;
          seek = undefined;
        } else if (elapsed < seekTimeoutMs) position = expected;
        else seek = undefined;
      } else if (previous && !paused) {
        position = previous.position;
        const elapsed = Math.max(0, now - previous.time);
        const rawDelta = raw - previous.raw;
        if (!!previous.rate !== !!rate) {
          if (transport === "spotify" && rate && Math.abs(rawDelta) <= maxPauseRollbackMs) resuming = true;
          resumeFrame = resuming ? frame : undefined;
          settleUntil = now + settleMs;
        } else if (!rate) {
          if (now >= settleUntil && Math.abs(rawDelta) > 35) position = raw;
        } else if ((now >= settleUntil && Math.abs(rawDelta - elapsed * rate) > 300 && Math.abs(rawDelta) > 250) ||
          (elapsed > (resuming ? seekTimeoutMs : settleMs) && Math.abs(raw - position) > 250)) {
          position = raw;
          resuming = false;
        } else if (elapsed || resuming) {
          // Multiple views can read at the same time. Only resume smoothing
          // can still advance then. Use the frame clock to share one movement
          // budget during Spotify's first frames after a delayed paint.
          const startup = resuming && now < settleUntil && frame !== undefined && resumeFrame !== undefined;
          const frameElapsed = startup ? Math.max(0, frame - resumeFrame!) : elapsed;
          if (startup) resumeFrame = frame;
          const step = (resuming ? Math.min(frameElapsed, 40) : elapsed) * previous.rate;
          const predicted = position + step;
          const correction = (raw - predicted) * Math.min(1, frameElapsed / 65);
          // Repeated short play/pause cycles can add more lag than a fixed
          // correction can recover. Ease larger gaps down across frames.
          const catchUp = resuming ? Math.min(1.5, Math.max(0.45, (raw - predicted) / 350)) : 0.45;
          const adjustment = Math.max(-step * 0.45, Math.min(step * catchUp, correction));
          // If the player has started progressing from an older anchor, let
          // the playhead move with it while the timing error closes.
          const limit = Math.max(raw + 65, position + Math.max(0, Math.min(rawDelta, step)) * 0.55);
          position = Math.max(position, Math.min(limit, predicted + adjustment));
          if (!startup && Math.abs(raw - position) < 1) resuming = false;
        }
      } else {
        // The old surface can read while React is switching to the new source.
        if (seek && now - seek.time >= seekTimeoutMs) seek = undefined;
        settleUntil = 0;
      }
      remember(source, position, raw, now, rate);
      return position + (at - now) * rate;
    },
    readMedia(audio: HTMLMediaElement, startMs: number, now: number, at?: number): number {
      const rate = audio.paused || audio.ended || audio.seeking || audio.readyState < 2 ? 0 : audio.playbackRate;
      return clock.read(audio.src, startMs + audio.currentTime * 1000, now, rate, audio.paused, at);
    },
  };
  return clock;
}
