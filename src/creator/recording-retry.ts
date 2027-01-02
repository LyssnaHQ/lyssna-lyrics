import { logDiagnostic } from "../diagnostics";
import type { Host } from "../host";
import type { RecordingGap, RecordingUpdate } from "./captured-replay";
import { recordingProbeMs, recordingSearchMs, type GapRecovery } from "./recording-alignment";
import {
  gapRecovery, gapSeek, interruptedRange, maxTrackRetries, retryPlan, urgentTailMs, verificationPosition,
  type Interruption, type RecordingTrack,
} from "./recording-gaps";
import { verificationSeek, type BlockGap } from "./recording-blocks";

export { retryLeadMs, urgentTailMs, type RecordingTrack } from "./recording-gaps";

const retryCooldownMs = 5000;
const lookupTimeoutMs = 8000;
const seekTimeoutMs = 2000;
const settleMs = 1500;

export type RecordingRewind = { ms: number; seek: number; gaps?: BlockGap[]; recovery?: GapRecovery };
export type RecordingApproach = { uri: string; target: number; tolerance: number; recovery?: GapRecovery };

type SeekRequest = { revision: number; target?: number; tolerance: number; rewind?: RecordingRewind; sentAt?: number };

type GapPlan = {
  gaps?: RecordingGap[];
  index: number;
  controller?: AbortController;
  timer?: number;
  seeking?: SeekRequest;
  checkAt?: number;
  survey?: GapRecovery;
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
  moved(rewind?: RecordingRewind): void;
  approach(approach?: RecordingApproach): void;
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
    actions.approach(undefined);
  }

  // Save a late interruption until the editor releases playback. Keep
  // the original seek target, but wait for audio after the last gap.
  function hold(gaps?: Interruption[], readyAt = 0) {
    const revision = actions.revision();
    if (!plan || plan.deferred !== revision) {
      cancel();
      plan = { index: 0, deferred: revision, interrupted: gaps };
    } else plan.interrupted ??= gaps;
    schedule(plan, readyAt);
  }

  // Tapping extends the deadline. A single timer suffices even for a
  // long series of taps. Avoid a timer unless there's a gap waiting.
  function schedule(work: GapPlan, readyAt: number) {
    const wait = Math.max(readyAt, retryAfter) - view.performance.now();
    if (wait > 0 && work.timer === undefined) work.timer = view.setTimeout(() => {
      work.timer = undefined;
      if (view.performance.now() < Math.max(readyAt, retryAfter)) schedule(work, readyAt);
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
    // The writer reports the committed frontier, including any section shift.
    const missing = summary.missingFrames;
    const through = summary.frames + missing;
    // A new gap takes priority over the idle tail. Keep a scheduled
    // interruption intact while its last packets are being saved.
    if (plan?.gaps && !plan.interrupted && missing > track.missingFrames &&
        (plan.watchingTail || plan.checkAt === undefined)) plan.checkAt = 0;
    track.missingFrames = missing;
    if (plan?.watchingTail && plan.checkAt !== 0) plan.checkAt = frontierCheck(track, through * 1000 / summary.sampleRate);
  }

  // Leave the last buffered samples for the normal handoff or repeat.
  function frontierCheck(track: RecordingTrack, position: number) {
    if (position + 3000 < track.duration) return position + 3000;
  }

  function unavailable(track: RecordingTrack) {
    // Leave time for a second check when the first fails near the end.
    // Back off normally if storage or Spotify Connect stays unavailable.
    track.unavailableCount = Math.min(6, track.unavailableCount + 1);
    const remaining = track.duration - host.position();
    const normal = retryCooldownMs * track.unavailableCount;
    const delay = track.unavailableCount <= 2 ? Math.max(120, Math.min(normal, remaining / 10)) : normal;
    track.retryAt = view.performance.now() + delay;
    // The playback poll covers longer delays without a separate timer.
    if (plan?.interrupted || delay < 500) hold(plan?.interrupted, track.retryAt);
    else cancel();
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
    let reads = 0;
    let pending = 0;
    function read() {
      if (plan !== work || !work.controller) return;
      // A late read can still be right. Near the end, allow up to two
      // more reads, accepting the first result within the same deadline.
      const remaining = track.duration - host.position();
      const left = lookupTimeoutMs - (view.performance.now() - started);
      const delay = Math.max(500, remaining / (3 - reads));
      if (retry && !track.unavailableCount && reads < 2 && remaining > delay + 120 &&
          remaining <= lookupTimeoutMs + 3000 && delay < left) {
        view.clearTimeout(work.timer);
        work.timer = view.setTimeout(read, delay);
      } else if (reads) work.timer = view.setTimeout(failed, left);
      reads++;
      pending++;
      void actions.missing(track.uri, track.duration, controller.signal).then(complete, () => {
        if (--pending === 0 && work.controller) failed();
      });
    }
    // A known interruption is missing from the current take already.
    // Check prior coverage without delaying the seek for a new save.
    void (interruptions ? Promise.resolve() : actions.flush()).then(read, failed);

    function complete(gaps: RecordingGap[]) {
      if (plan !== work || !work.controller) return;
      if (pending > 1) controller.abort();
      view.clearTimeout(work.timer);
      work.timer = undefined;
      work.controller = undefined;
      const available = (gap: RecordingGap) => retryPlan(track, gap).available;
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
      logDiagnostic?.("creator", "recording-gap-plan", {
        trackNumber: track.trackNumber, durationMs: track.duration, positionMs: host.position(),
        reads, elapsedMs: view.performance.now() - started, interruptions: interruptions?.length,
        retry, total: gaps.length, eligible: work.gaps.length, attempts: track.attempts.length,
        startMs: work.gaps[0]?.start, endMs: work.gaps[0]?.end,
        nextStartMs: work.gaps[1]?.start, nextEndMs: work.gaps[1]?.end, lastEndMs: work.gaps.at(-1)?.end,
      });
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
    }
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
    const { start, end, suspect, rate, blockOrigin, blockFrames } = gap;
    if (plan?.seeking?.target !== undefined || start >= end || start >= track.duration) return;
    // Earlier gaps normally wait for a save. Keep their block timing
    // as well, since one retry can cover several interruptions.
    const related = track.blockGaps?.find(item => item.start < end && start < item.end);
    const known = blockOrigin !== undefined && related?.rate === rate && related.blockFrames === blockFrames;
    if (blockOrigin !== undefined && !known) {
      const gaps = track.blockGaps ??= [];
      if (gaps.length >= maxTrackRetries) gaps.shift();
      gaps.push({ start, end, rate, phase: blockOrigin % blockFrames, blockFrames });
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
      return hold([gap], track.retryAt);
    }
    cancel();
    lookup(track, true, [gap]);
  }

  function seek(track: RecordingTrack, work: GapPlan, gap: RecordingGap, to: number,
    retry: boolean, attempt: number, entered: () => void, recovery?: GapRecovery) {
    const revision = actions.revision();
    const request: SeekRequest = { revision, tolerance: 1000 };
    work.seeking = request;
    function failed() {
      if (plan !== work || work.seeking !== request) return;
      if (request.target !== undefined && acceptPosition(host.position())) return;
      if (!retry) suppress();
      else unavailable(track);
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
      const position = host.position();
      // A command can arrive well after its promise resolves. Give a
      // slow player extra time if there's still room for another check.
      const wait = Math.min(2750, Math.max(seekTimeoutMs, track.duration - position - 550));
      work.timer = view.setTimeout(failed, wait);
      request.target = to;
      if (logDiagnostic) request.sentAt = view.performance.now();
      // On a short track the old position may already be less than a
      // second from the target. Require movement toward the request.
      const distance = Math.abs(position - to);
      request.tolerance = Math.min(1000, Math.max(50, distance / 2));
      if (retry) {
        const previous = logDiagnostic && retryPlan(track, gap);
        track.attempts.push({ ...gap, survey: recovery });
        actions.notice("checking");
        if (recovery && !work.interrupted && gap.start >= recordingProbeMs &&
            gap.end + recordingProbeMs <= track.duration && gap.end - gap.start <= recordingSearchMs) {
          recovery.target = { startMs: gap.start, endMs: gap.end, seekMs: to };
          work.survey = recovery;
        }
        if (previous) logDiagnostic?.("creator", "recording-retry", {
          trackNumber: track.trackNumber, startMs: gap.start, endMs: gap.end, seekMs: to, attempt: previous.count + 1,
          positionMs: position, distanceMs: distance, toleranceMs: request.tolerance, interrupted: !!work.interrupted,
          previousSeekMs: previous.survey?.target?.seekMs, previousReachMs: previous.survey?.reachMs,
          confirming: recovery?.confirmSeekMs !== undefined, avoidZero: previous.avoidZero,
          previousUnmatched: previous.survey?.target?.checked?.unmatched,
          stage: attempt + 1, trackAttempts: track.attempts.length,
          strategy: recovery?.reachMs ? "wide" : "ordinary", reachMs: recovery?.reachMs,
        });
      }
      entered();
      track.lastPosition = undefined;
      if (retry) request.rewind = {
        ms: position, seek: to, gaps: track.blockGaps?.slice(), recovery,
      };
      // Capture can begin the replay before the seek is accepted. Tag the
      // approach now as well as carrying it through the accepted rewind.
      actions.approach({ uri: track.uri, target: to, tolerance: request.tolerance, recovery: request.rewind?.recovery });
      return true;
    }).then(() => {
      if (plan !== work || work.seeking !== request) return;
      if (request.target === undefined) failed();
      else acceptPosition(host.position());
    }, () => {
      if (plan !== work || work.seeking !== request) return;
      if (!retry || request.target === undefined) return failed();
      // A rejection can precede a successful position update. Near
      // handoff, reserve a short window for any remaining attempts.
      const remaining = track.duration - host.position();
      if (remaining > seekTimeoutMs + 600 && !attempt) return;
      view.clearTimeout(work.timer);
      work.timer = view.setTimeout(failed, Math.min(1300, Math.max(280, remaining - (attempt ? 380 : 760))));
    });
  }

  function sync(track: RecordingTrack, retry: boolean) {
    const position = host.position();
    if (!Number.isFinite(position)) return;
    if (plan?.seeking) {
      if (plan.seeking.target === undefined || !acceptPosition(position)) return;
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
      // A wide check may still be collecting the right shoulder. Wait for
      // its transaction, bounded by the requested reach, a grouped gap and
      // the alignment radius. Leave time for another seek near handoff.
      const survey = plan.survey;
      if (survey?.reachMs && survey.target && !survey.target.checked && plan.checkAt < track.duration) {
        const deadline = Math.min(track.duration - settleMs, plan.checkAt + survey.reachMs + 2 * recordingSearchMs);
        if (position < deadline) return;
        logDiagnostic?.("creator", "recording-survey-timeout", {
          startMs: survey.target.startMs, endMs: survey.target.endMs, positionMs: position, deadlineMs: deadline,
        });
      }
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
    const next = retry ? retryPlan(track, gap) : undefined;
    const attempt = next?.stage ?? 0;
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
    if (retry && tail && !work.interrupted && track.attempts.length && gap.start - position < 3000 && position < to) return entered();
    const latest = retry ? gap.start + (tail ? 2000 : 0) : gap.ending ? gap.seek + 250 : gap.start + 200;
    if (!work.interrupted && position >= to - 250 && (position <= latest || work.index > 0)) return entered();
    if (retry && track.attempts.length >= maxTrackRetries) {
      logDiagnostic?.("creator", "recording-track-retry-limit", {
        trackNumber: track.trackNumber, attempts: track.attempts.length, remaining: gaps.length - work.index,
        startMs: gap.start, endMs: gap.end, missingFrames: track.missingFrames,
      });
      suppress();
      actions.notice("failed");
      return;
    }
    const recovery = retry ? gapRecovery(attempt, gap, track.duration,
      work.interrupted ? undefined : gaps, next?.survey) : undefined;
    if (retry) {
      to = gapSeek(gap, track.duration, attempt, to, recovery, !work.interrupted && next?.avoidZero,
        work.interrupted ? undefined : next?.survey);
      // A confirmation already carries the seek after block adjustment.
      if (track.blockGaps && recovery?.confirmSeekMs === undefined)
        to = verificationSeek(track.blockGaps, gap, to, position, attempt);
    }
    seek(track, work, gap, to, retry, attempt, entered, recovery);
  }

  // A dispatched command may never move playback. Keep the original
  // recording clock until the player actually reaches the target.
  function acceptPosition(position: number) {
    const work = plan;
    if (!work || work.seeking?.target === undefined) return true;
    const { revision, target, tolerance, rewind, sentAt } = work.seeking;
    if (!(Math.abs(position - target) < tolerance)) return false;
    logDiagnostic?.("creator", "recording-seek-landed", {
      seekMs: target, positionMs: position, deltaMs: position - target, toleranceMs: tolerance,
      elapsedMs: sentAt === undefined ? undefined : view.performance.now() - sentAt,
      sameRevision: actions.revision() === revision, reachMs: rewind?.recovery?.reachMs,
    });
    view.clearTimeout(work.timer);
    work.timer = undefined;
    work.seeking = undefined;
    if (actions.revision() === revision) actions.moved(rewind);
    return true;
  }

  return {
    sync, saved, cancel, suspend, resume, defer, suppress, interrupted, acceptPosition,
    ready: () => view.performance.now() >= retryAfter,
  };
}
