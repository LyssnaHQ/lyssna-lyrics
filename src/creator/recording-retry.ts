import { logDiagnostic } from "../diagnostics";
import type { Host } from "../host";
import type { RecordingGap, RecordingUpdate } from "./captured-replay";

export const retryCooldownMs = 5000;
const maxGapRetries = 3;
const maxTrackRetries = 12;
const lookupTimeoutMs = 8000;
const seekTimeoutMs = 2000;
const settleMs = 1500;

export type RecordingTrack = {
  uri: string;
  duration: number;
  complete?: boolean;
  hasAudio?: boolean;
  advancing?: boolean;
  attempts: RecordingGap[];
  unavailableCount: number;
  missingFrames: number;
  through?: number;
  lastPosition?: number;
  retryAt?: number;
};

type Interruption = { start: number; end: number; suspect: boolean };

type SeekRequest = { target?: number; tolerance: number };

type GapPlan = {
  gaps?: RecordingGap[];
  index: number;
  controller?: AbortController;
  timer?: number;
  seeking?: SeekRequest;
  checkAt?: number;
  settledAt?: number;
  watchingTail?: boolean;
  interrupted?: boolean;
  holdUntil?: number;
  verifyThrough?: number;
};

type Actions = {
  flush(): Promise<void>;
  missing(uri: string, duration: number, signal: AbortSignal): Promise<RecordingGap[]>;
  canFill(track: RecordingTrack): boolean;
  sync(): void;
  revision(): number;
  dispatched(): void;
  notice(status: "checking" | "failed" | "clear"): void;
};

function attemptsFor(track: RecordingTrack, gap: RecordingGap) {
  // Count a shrinking internal gap once per seek. A moving recording
  // frontier and disjoint dropouts each get their own attempts.
  let count = 0;
  for (const previous of track.attempts) {
    if (previous.start < gap.end && gap.start < previous.end &&
        (previous.end < track.duration || Math.abs(previous.start - gap.start) < 250)) count++;
  }
  return count;
}

export function createRecordingRetry(host: Host, view: Window, actions: Actions) {
  let plan: GapPlan | undefined;

  function cancel() {
    const old = plan;
    plan = undefined;
    if (old?.timer !== undefined) view.clearTimeout(old.timer);
    old?.controller?.abort();
  }

  function suppress() {
    cancel();
    plan = { gaps: [], index: 0 };
  }

  function saved(track: RecordingTrack, summary: RecordingUpdate) {
    if (summary.missingFrames === undefined) return;
    // A repair may write an earlier tile. Never move the known recording
    // frontier backwards when checking for a new hole behind it.
    const through = Math.max(track.through ?? 0, summary.frames + summary.missingFrames);
    const missing = through - summary.frames;
    // A newly confirmed gap takes priority over the idle-tail check.
    if (plan?.gaps && missing > track.missingFrames && (plan.watchingTail || plan.checkAt === undefined)) plan.checkAt = 0;
    track.through = through;
    track.missingFrames = missing;
    if (plan?.watchingTail && plan.checkAt !== 0) plan.checkAt = frontierCheck(track, through * 1000 / summary.sampleRate);
  }

  // Leave the last buffered samples for the normal handoff or repeat.
  function frontierCheck(track: RecordingTrack, position: number) {
    if (position + 3000 < track.duration) return position + 3000;
  }

  function unavailable(track: RecordingTrack) {
    // No seek reached the player. Preserve the audio attempt budget and
    // reduce polling while storage or Spotify Connect stays unavailable.
    track.unavailableCount = Math.min(6, track.unavailableCount + 1);
    track.retryAt = view.performance.now() + retryCooldownMs * track.unavailableCount;
    cancel();
    actions.notice("failed");
  }

  function lookup(track: RecordingTrack, retry: boolean, interruption?: Interruption) {
    const work: GapPlan = { index: 0 };
    plan = work;
    if (!track.hasAudio && !interruption) {
      work.gaps = [];
      work.watchingTail = retry;
      return;
    }
    const controller = new AbortController();
    work.controller = controller;
    function failed() {
      if (plan !== work) return;
      if (retry) unavailable(track);
      else suppress();
      logDiagnostic?.("creator", "auto-record-gap-lookup-failed");
    }
    // Abort alone can't settle an outstanding flush or a blocked IDB open.
    work.timer = view.setTimeout(failed, lookupTimeoutMs);
    // A known interruption is missing from the current take already.
    // Check prior coverage without delaying the seek for a new save.
    void (interruption ? Promise.resolve() : actions.flush()).then(() => {
      controller.signal.throwIfAborted();
      return actions.missing(track.uri, track.duration, controller.signal);
    }).then(gaps => {
      if (plan !== work) return;
      view.clearTimeout(work.timer);
      work.timer = undefined;
      work.controller = undefined;
      if (interruption) gaps = interruptedRange(track, gaps, interruption);
      work.gaps = retry ? gaps.filter(gap => attemptsFor(track, gap) < maxGapRetries) : gaps;
      if (!work.gaps.length) track.unavailableCount = 0;
      else if (interruption) {
        work.interrupted = true;
        if (interruption.suspect) waitForShoulder(work, track.duration, interruption.end);
      }
      if (work.gaps.length < gaps.length) {
        logDiagnostic?.("creator", "recording-retry-exhausted", {
          skipped: gaps.length - work.gaps.length, remaining: work.gaps.length, attempts: track.attempts.length,
        });
        actions.notice("failed");
      } else if (gaps.every(gap => gap.end >= track.duration)) actions.notice("clear");
      actions.sync();
    }).catch(failed);
  }

  // Charge only the observed interval, even when the rest of the
  // unwritten tail still appears as one large gap in storage.
  function interruptedRange(track: RecordingTrack, gaps: RecordingGap[], { start, end }: Interruption) {
    if (!track.hasAudio && !gaps.length) {
      // A short track can reach its ending before the first save.
      return [{ start, end, ending: true, seek: Math.max(0, Math.min(start - 1000, track.duration - 3000)) }];
    }
    const gap = gaps.find(gap => gap.start < end && start < gap.end);
    return gap ? [{ ...gap, start: Math.max(start, gap.start), end: Math.min(end, gap.end) }] : [];
  }

  function waitForShoulder(work: GapPlan, duration: number, end: number) {
    // Save enough after a possible rest for the next pass to verify it.
    const wait = Math.min(end + 280, duration - 65) - host.position();
    if (wait > 0) {
      work.holdUntil = view.performance.now() + wait;
      work.timer = view.setTimeout(actions.sync, wait);
    }
  }

  // At the end there may be no time left for the usual save callback.
  // A definite interruption is stronger evidence than a buffered tail.
  function interrupted(track: RecordingTrack, start: number, end: number, suspect: boolean) {
    if (plan?.seeking || plan?.controller || start >= end || start >= track.duration ||
        end < track.duration - 2000 || !actions.canFill(track) ||
        (track.retryAt !== undefined && view.performance.now() < track.retryAt)) return;
    // A returning zero run can be a genuine rest. Let the current
    // pass collect its second shoulder and verify it before seeking again.
    if (suspect && ((plan?.holdUntil !== undefined && end + 90 < track.duration) ||
        end + 20 <= (plan?.verifyThrough ?? 0) ||
        track.attempts.some(gap => gap.start < end && start < gap.end))) return;
    cancel();
    lookup(track, true, { start, end, suspect });
  }

  function arrived(work: GapPlan) {
    view.clearTimeout(work.timer);
    work.timer = undefined;
    work.seeking = undefined;
  }

  function seek(track: RecordingTrack, work: GapPlan, gap: RecordingGap, to: number,
    retry: boolean, attempt: number, entered: () => void) {
    const revision = actions.revision();
    const request: SeekRequest = { tolerance: 1000 };
    work.seeking = request;
    function failed() {
      if (plan !== work || work.seeking !== request) return;
      if (request.target !== undefined && Math.abs(host.position() - to) < request.tolerance) return arrived(work);
      if (!retry) suppress();
      else if (request.target === undefined) unavailable(track);
      else {
        track.retryAt = view.performance.now() + retryCooldownMs;
        cancel();
        actions.notice("failed");
      }
      logDiagnostic?.("creator", "auto-record-seek-failed", { dispatched: request.target !== undefined });
    }
    // Bound both Spotify Connect's local-device check and the seek. A late
    // guard from a timed-out operation must never rewind a newer take.
    work.timer = view.setTimeout(failed, seekTimeoutMs);
    void host.seek(to, () => {
      if (plan !== work || work.seeking !== request || request.target !== undefined) return false;
      if (!actions.canFill(track) || actions.revision() !== revision) {
        cancel();
        return false;
      }
      view.clearTimeout(work.timer);
      work.timer = view.setTimeout(failed, seekTimeoutMs);
      request.target = to;
      // On a short track the old position may already be less than a
      // second from the target. Require movement toward the request.
      const distance = Math.abs(host.position() - to);
      request.tolerance = Math.min(1000, Math.max(50, distance / 2));
      if (retry) {
        track.attempts.push(gap);
        actions.notice("checking");
        logDiagnostic?.("creator", "recording-retry", {
          startMs: gap.start, endMs: gap.end, seekMs: to, attempt: attempt + 1,
        });
      }
      entered();
      track.lastPosition = undefined;
      actions.dispatched();
      return true;
    }).then(() => {
      if (plan !== work || work.seeking !== request) return;
      if (request.target === undefined) failed();
      else if (Math.abs(host.position() - to) < request.tolerance) arrived(work);
    }, failed);
  }

  function sync(track: RecordingTrack, retry: boolean) {
    const position = host.position();
    if (!Number.isFinite(position)) return;
    if (plan?.seeking) {
      if (plan.seeking.target === undefined || waitingForSeek(position)) return;
      arrived(plan);
    }
    const now = view.performance.now();
    const previous = track.lastPosition;
    track.lastPosition = position;
    // Keep this clock across pause, buffering and temporary loss of the
    // capture stream. A repeat can resume well past the first second.
    if (previous !== undefined && previous > track.duration - 2000 && previous - position > 1000) {
      cancel();
      if (retry) track.retryAt = Math.max(track.retryAt ?? 0, now + 400);
    }
    if (track.retryAt !== undefined && now < track.retryAt) return;
    if (plan?.checkAt !== undefined) {
      if (position < plan.checkAt) return;
      // Near the end there may be too little playback left for the usual
      // buffer. Wait for late packets or re-read on the next playthrough.
      if (plan.checkAt === track.duration && now < (plan.settledAt ??= now + settleMs)) return;
      cancel();
    }
    if (!plan) return lookup(track, retry);

    const work = plan;
    if (work.holdUntil !== undefined) {
      if (now < work.holdUntil) return;
      view.clearTimeout(work.timer);
      work.timer = undefined;
      work.holdUntil = undefined;
    }
    const gaps = work.gaps;
    if (!gaps || work.index >= gaps.length) return;
    if (work.index && position < gaps[work.index - 1].end + 750) return;
    const gap = gaps[work.index];
    const tail = gap.end >= track.duration;
    const attempt = retry ? attemptsFor(track, gap) : 0;
    const to = Math.max(0, Math.min(gap.seek, gap.start - (attempt + 1) * 1000));
    function entered() {
      work.index++;
      track.unavailableCount = 0;
      if (!retry) return;
      if (work.interrupted) {
        // A single rewind can verify multiple nearby rests. Do not
        // restart midway through a region the last pass already played.
        work.verifyThrough = host.position();
        work.checkAt = track.duration;
        return;
      }
      work.watchingTail = tail;
      // Saved packets keep pushing a live frontier ahead. If it stops
      // moving, recover even when no further save callback fires.
      work.checkAt = tail ? frontierCheck(track, gap.start) : Math.min(track.duration, gap.end + settleMs);
    }
    // An open tail usually represents buffered audio still being written.
    const latest = retry ? gap.start + (tail ? 2000 : 0) : gap.ending ? gap.seek + 250 : gap.start + 200;
    if (!work.interrupted && position >= to - 250 && (position <= latest || work.index > 0)) return entered();
    if (retry && track.attempts.length >= maxTrackRetries) {
      suppress();
      actions.notice("failed");
      return;
    }
    seek(track, work, gap, to, retry, attempt, entered);
  }

  // A delayed seek still reports the previous clock. Never start a
  // fresh take at that position while Spotify processes the request.
  function waitingForSeek(position: number) {
    const request = plan?.seeking;
    return request?.target !== undefined && Math.abs(position - request.target) >= request.tolerance;
  }

  return { sync, saved, cancel, suppress, interrupted, waitingForSeek };
}
