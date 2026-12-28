import { ignoreFailure } from "../ignore-failure";
import { useLatest } from "../component-refs";
import { watchLyssnaEvents } from "../lyssna-events";
import { useEffect, useRef, useState } from "react";
import { cachedLyssnaProfile, readLyssnaProfile } from "../lyssna-account";
import { submissionPath, type LockHolder, type ReviewLock, type ReviewLockState, type ReviewSubmission } from "./review-api";
import { releaseReviewLock, takeReviewLock } from "./review-actions";

// The review lock: the reviewer working on a submission. Opening a pending submission takes it, the open event
// stream keeps it alive, and leaving the submission releases it. Only its holder can decide; another reviewer
// takes it over first, which Lyssna posts to its Discord. The API sends changes as server-sent events, so
// nothing here polls.

interface LockEvent {
  submission_id: string;
  lock: ReviewLock | null;
  reason: "taken" | "takeover" | "renewed" | "released" | "left" | "expired" | "closed";
  previous?: LockHolder;
  status?: string;
}

export const holderName = (holder: LockHolder) => holder.username ? `@${holder.username}` : "A deleted account";

/** Every review lock, kept current, while the queue is shown; null until the stream has sent them. Submissions
 *  decided or withdrawn elsewhere are reported so the queue can drop them. */
export function useQueueLocks(enabled: boolean, onClosed: (id: string) => void) {
  const [locks, setLocks] = useState<Record<string, ReviewLock> | null>(null);
  const closed = useLatest(onClosed);
  useEffect(() => {
    if (!enabled) return;
    const stop = watchLyssnaEvents("/v1/queue/events", (event, data) => {
      if (event === "locks") {
        const all = (data as { locks?: ReviewLock[] }).locks ?? [];
        setLocks(Object.fromEntries(all.map(lock => [lock.submission_id, lock])));
        return;
      }
      const change = data as LockEvent;
      setLocks(current => {
        if (!current || (!change.lock && !Object.hasOwn(current, change.submission_id))) return current;
        const next = { ...current };
        if (change.lock) next[change.submission_id] = change.lock;
        else delete next[change.submission_id];
        return next;
      });
      if (event === "closed") closed.current(change.submission_id);
    });
    return () => {
      stop();
      setLocks(null);
    };
  }, [enabled]);
  return locks;
}

export interface ReviewLockView {
  lock: ReviewLock | null;
  /** This reviewer holds the lock. */
  ours: boolean;
  /** Nobody else holds it, so this reviewer may decide. */
  free: boolean;
  canTakeOver: boolean;
  busy: boolean;
  /** Why this reviewer lost the lock, when they did. */
  lost?: string;
  error?: string;
  take(): void;
  takeOver(): void;
  release(): void;
}

/** A submission's lock while the reviewer has it open. A pending submission's free lock is taken on opening,
 *  unless the reviewer sent it; the lock is released when they leave it. */
export function useReviewLock(submission: ReviewSubmission | undefined, enabled: boolean, onClosed: () => void): ReviewLockView | undefined {
  const id = submission?.id;
  const autoTake = submission?.status === "pending";
  const submitter = submission?.submitter_id;
  const [lock, setLock] = useState<ReviewLock | null>(null);
  const [mine, setMine] = useState(() => cachedLyssnaProfile()?.id);
  const [canTakeOver, setCanTakeOver] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState<string>();
  const [error, setError] = useState<string>();
  const holdBack = useRef(false);
  const held = useRef(false);
  // The submission on screen, so an answer about one the reviewer has left is not applied to the next.
  const open = useRef<string | undefined>(undefined);
  const mineRef = useLatest(mine);
  const closed = useLatest(onClosed);
  const ours = !!lock && !!mine && lock.user.id === mine;
  held.current = ours;

  const take = async (lockId: string, takeover: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      const state: ReviewLockState = await takeReviewLock(lockId, takeover);
      if (open.current !== lockId) {
        // a lock that arrives after the reviewer left is given back
        if (state.ours) void releaseReviewLock(lockId).catch(ignoreFailure);
        return;
      }
      setLock(state.lock);
      setCanTakeOver(state.can_take_over);
      if (state.ours && state.lock) {
        setMine(state.lock.user.id);
        holdBack.current = false;
        setLost(undefined);
      }
    } catch (failure) {
      if (open.current === lockId) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (open.current === lockId) setBusy(false);
    }
  };

  useEffect(() => {
    if (!enabled || !id) return;
    let live = true;
    holdBack.current = !autoTake;
    open.current = id;
    setBusy(false);
    setLock(null);
    setLost(undefined);
    setError(undefined);
    const account = readLyssnaProfile().then(profile => {
      if (live && profile?.id) setMine(profile.id);
      return profile?.id;
    });
    const stop = watchLyssnaEvents(`${submissionPath(id)}/review-lock/events`, (event, data) => {
      if (!live) return;
      if (event === "state") {
        const state = data as ReviewLockState;
        setLock(state.lock);
        setCanTakeOver(state.can_take_over);
        // a reviewer reading their own submission doesn't hold it up
        if (!state.lock && !holdBack.current) void account.then(me => {
          if (live && me && me !== submitter) void take(id, false);
        });
        return;
      }
      if (event === "closed") {
        setLock(null);
        closed.current();
        return;
      }
      const change = data as LockEvent;
      if (held.current && change.lock?.user.id !== mineRef.current) {
        holdBack.current = true;
        if (change.reason === "takeover" && change.lock) setLost(`${holderName(change.lock.user)} took over this review.`);
        else if (change.reason === "expired") setLost("Your review lock ran out.");
      }
      setLock(change.lock);
    });
    return () => {
      live = false;
      open.current = undefined;
      stop();
      if (held.current) void releaseReviewLock(id).catch(ignoreFailure);
      held.current = false;
      setLock(null);
    };
  }, [enabled, id, autoTake, submitter]);

  if (!enabled || !id) return;
  return {
    lock,
    ours,
    free: !lock || ours,
    canTakeOver,
    busy,
    lost,
    error,
    take: () => void take(id, false),
    takeOver: () => void take(id, true),
    release: () => {
      setBusy(true);
      setError(undefined);
      releaseReviewLock(id)
        .then(() => {
          if (open.current !== id) return;
          holdBack.current = true;
          setLock(null);
        })
        .catch(failure => {
          if (open.current === id) setError(failure instanceof Error ? failure.message : String(failure));
        })
        .finally(() => {
          if (open.current === id) setBusy(false);
        });
    },
  };
}
