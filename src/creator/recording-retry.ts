import { logDiagnostic } from "../diagnostics";
import type { Host } from "../host";
import type { RecordingGap, RecordingUpdate } from "./captured-replay";
import { captureBlockFrames, recordingProbeMs } from "./recording-alignment";
import {
  attemptsFor, interruptedRange, maxGapRetries, maxTrackRetries, urgentTailMs, verificationPosition,
  type Interruption, type RecordingTrack,
} from "./recording-gaps";
import { verificationSeek, type BlockGap } from "./recording-blocks";

export { retryLeadMs, urgentTailMs, type RecordingTrack } from "./recording-gaps";

const retryCooldownMs = 5000;
const lookupTimeoutMs = 8000;
const seekTimeoutMs = 2000;
const settleMs = 1500;

export type RecordingRewind = { ms: number; seek: number; gaps?: BlockGap[] };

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
  interrupted?: Interruption[];
  deferred?: number;
  holdUntil?: number;
  verifyThrough?: number;
};

type Actions = {
  flush(): Promise<void>;
  missing(uri: string, duration: number, signal: AbortSignal): Promise<RecordingGap[]>;
  canFill(track: RecordingTrack): boolean;
  sync(): void;
  revision(): number;
  localPlaybackCheckMs(): number;
  dispatched(rewind?: RecordingRewind): void;
  notice(status: "checking" | "failed" | "clear"): void;
};

export function createRecordingRetry(host: Host, view: Window, actions: Actions) {
  let plan: GapPlan | undefined;
  let retryAfter = 0;

  function cancel() {
    const old = plan;
    plan = undefined;
    if (old?.timer !== undefined) view.clearTimeout(old.timer);
    old?.controller?.abort();
  }

  // Save a late interruption until the editor releases playback. Keep
  // the original seek target, but wait for audio after the last gap.
  function hold(gaps: Interruption[]) {
    const revision = actions.revision();
    if (!plan || plan.deferred !== revision) {
      cancel();
      plan = { index: 0, deferred: revision, interrupted: gaps };
    }
    schedule(plan);
  }

  // Tapping extends the deadline. A single timer suffices even for a
  // long series of taps. Avoid a timer unless there's a gap waiting.
  function schedule(work: GapPlan) {
    const wait = retryAfter - view.performance.now();
    if (wait > 0 && work.timer === undefined) work.timer = view.setTimeout(() => {
      work.timer = undefined;
      if (view.performance.now() < retryAfter) schedule(work);
      else actions.sync();
    }, wait);
  }

  function defer() {
    retryAfter = view.performance.now() + retryCooldownMs;
    if (plan?.interrupted && !plan.index) hold(plan.interrupted);
  }

  function suspend() {
    // A seek already sent to Spotify still owns the next clock change.
    if (plan?.seeking?.target !== undefined) return;
    if (plan?.interrupted && !plan.index) hold(plan.interrupted);
    else cancel();
  }

  function resume() {
    // A layout effect may immediately block again. Re-check after
    // that update, before the next 250 ms playback poll.
    if (plan?.deferred !== undefined) queueMicrotask(() => {
      if (plan?.deferred !== undefined) actions.sync();
    });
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
    // A new gap takes priority over the idle tail. Keep a scheduled
    // interruption intact while its last packets are being saved.
    if (plan?.gaps && !plan.interrupted && missing > track.missingFrames &&
        (plan.watchingTail || plan.checkAt === undefined)) plan.checkAt = 0;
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

  function lookup(track: RecordingTrack, retry: boolean, interruptions?: Interruption[], resumeAt?: number) {
    const work: GapPlan = { index: 0, interrupted: interruptions };
    const started = view.performance.now();
    plan = work;
    if (!track.hasAudio && !interruptions) {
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
    void (interruptions ? Promise.resolve() : actions.flush()).then(() => {
      controller.signal.throwIfAborted();
      return actions.missing(track.uri, track.duration, controller.signal);
    }).then(gaps => {
      if (plan !== work) return;
      view.clearTimeout(work.timer);
      work.timer = undefined;
      work.controller = undefined;
      const available = (gap: RecordingGap) => attemptsFor(track, gap) < maxGapRetries;
      if (interruptions) {
        const urgent = interruptedRange(track, gaps, interruptions, available);
        // An old take may already cover this loss, or this gap may have
        // spent its attempts. Confirm any other earlier gaps after a save.
        if (!urgent.some(available) && gaps.some(gap =>
            gap.end < track.duration && gap.end <= host.position() && available(gap)))
          return lookup(track, retry);
        gaps = urgent;
      }
      work.gaps = retry ? gaps.filter(available) : gaps;
      if (!work.gaps.length) {
        work.interrupted = undefined;
        track.unavailableCount = 0;
      } else if (interruptions) {
        if (view.performance.now() - started >= recordingProbeMs) resumeAt = host.position();
        if (interruptions[0].suspect || resumeAt !== undefined || interruptions.length > 1)
          waitForShoulder(work, track, resumeAt);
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

  function waitForShoulder(work: GapPlan, track: RecordingTrack, resumeAt?: number) {
    const position = verificationPosition(track, work.interrupted!, actions.localPlaybackCheckMs(), resumeAt);
    const wait = position - host.position();
    view.clearTimeout(work.timer);
    work.holdUntil = undefined;
    if (wait > 0) {
      work.holdUntil = view.performance.now() + wait;
      work.timer = view.setTimeout(actions.sync, wait);
    }
  }

  // At the end there may be no time left for the usual save callback.
  // A definite interruption is stronger evidence than a buffered tail.
  function interrupted(track: RecordingTrack, gap: Interruption) {
    const { start, end, suspect, rate, blockOrigin } = gap;
    if (plan?.seeking?.target !== undefined || start >= end || start >= track.duration) return;
    // Earlier gaps normally wait for a save. Keep their block timing
    // as well, since one retry can cover several interruptions.
    const related = track.blockGaps?.find(item => item.start < end && start < item.end);
    const known = blockOrigin !== undefined && related?.rate === rate;
    if (blockOrigin !== undefined && !known) {
      const gaps = track.blockGaps ??= [];
      if (gaps.length >= maxTrackRetries) gaps.shift();
      gaps.push({ start, end, rate, phase: blockOrigin % captureBlockFrames });
    }
    if (end < track.duration - urgentTailMs && !(known && plan?.interrupted)) return;
    // Several losses can arrive during one lookup, editor hold or
    // device check. A covered or exhausted gap must not hide the next.
    if (plan?.interrupted && !plan.index) {
      const observed = plan.interrupted;
      if (observed.length === maxTrackRetries) observed.pop();
      observed.push(gap);
      if (plan.holdUntil !== undefined) {
        waitForShoulder(plan, track);
        if (plan.holdUntil === undefined) actions.sync();
      }
      return;
    }
    if (plan?.seeking) return;
    if (suspect) {
      // Stable zeros can be a musical rest. A moving interval or
      // another whole-block stall still needs an independent take.
      const previous = plan?.interrupted?.[0];
      const moved = previous?.suspect && previous.start < end && start < previous.end &&
        Math.round(Math.max(Math.abs(previous.start - start), Math.abs(previous.end - end)) * rate / 1000) > 1;
      if (!known && !moved && (end + (related ? 0 : 20) <= (plan?.verifyThrough ?? 0) ||
          track.attempts.some(gap => gap.start < end && start < gap.end))) return;
    }
    if (!actions.canFill(track) || (track.retryAt !== undefined && view.performance.now() < track.retryAt)) {
      return hold([gap]);
    }
    cancel();
    lookup(track, true, [gap]);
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
      if (actions.revision() !== revision || !actions.canFill(track)) {
        if (retry && actions.revision() === revision) suspend();
        else cancel();
        return false;
      }
      view.clearTimeout(work.timer);
      work.timer = view.setTimeout(failed, seekTimeoutMs);
      request.target = to;
      // On a short track the old position may already be less than a
      // second from the target. Require movement toward the request.
      const position = host.position();
      const distance = Math.abs(position - to);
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
      actions.dispatched(retry ? { ms: position, seek: to, gaps: track.blockGaps?.slice() } : undefined);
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
    if (plan?.deferred !== undefined) {
      const { interrupted: gaps, deferred } = plan;
      cancel();
      if (retry && gaps && deferred === actions.revision() && position >= gaps[0].start)
        return lookup(track, true, gaps, position);
    }
    // A save from the previous take can announce a gap as the player
    // resumes. Allow one pause buffer for a second gap to arrive.
    if (track.resumeCheck !== undefined) {
      if (retry && !plan?.interrupted && position < track.resumeCheck) return;
      track.resumeCheck = undefined;
    }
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
    let to = Math.max(0, Math.min(gap.seek, gap.start - (attempt + 1) * 1000));
    function entered() {
      work.index++;
      track.unavailableCount = 0;
      if (!retry) return;
      if (work.interrupted) {
        // A single rewind can verify multiple nearby rests. Do not
        // restart midway through a region the last pass already played.
        work.verifyThrough = host.position() - work.interrupted[0].latencyMs;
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
    if (retry && track.blockGaps) to = verificationSeek(track.blockGaps, gap, to, position, attempt);
    seek(track, work, gap, to, retry, attempt, entered);
  }

  // A delayed seek still reports the previous clock. Never start a
  // fresh take at that position while Spotify processes the request.
  function waitingForSeek(position: number) {
    const request = plan?.seeking;
    return request?.target !== undefined && Math.abs(position - request.target) >= request.tolerance;
  }

  return {
    sync, saved, cancel, suspend, resume, defer, suppress, interrupted, waitingForSeek,
    ready: () => view.performance.now() >= retryAfter,
  };
}
