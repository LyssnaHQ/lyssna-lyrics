import { useEffect, useRef, useState } from "react";
import { cachedLyssnaProfile, lyssnaAccountStream, readLyssnaProfile } from "../lyssna-account";
import { releaseReviewLock, takeReviewLock, type LockHolder, type ReviewLock, type ReviewLockState, type ReviewSubmission } from "./review-api";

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

const pause = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); resolve(); }, { once: true });
});

async function readEvents(body: ReadableStream<Uint8Array>, on: (event: string, data: unknown) => void, signal: AbortSignal) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  signal.addEventListener("abort", () => void reader.cancel().catch(() => {}), { once: true });
  let buffer = "";
  let event = "";
  let data = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done || signal.aborted) return;
    buffer += decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end).replace(/\r$/, "");
      buffer = buffer.slice(end + 1);
      if (!line) {
        if (event) {
          try { on(event, JSON.parse(data)); }
          catch { /* a malformed event is skipped */ }
        }
        event = data = "";
      } else if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data += (data ? "\n" : "") + line.slice(5).trimStart();
    }
  }
}

/** Follows a review event stream, reconnecting when it ends, until the returned function is called. */
export function watchLyssnaEvents(path: string, on: (event: string, data: unknown) => void, connected?: () => void) {
  const abort = new AbortController();
  void (async () => {
    let retry = 3_000;
    while (!abort.signal.aborted) {
      let wait = retry;
      retry = Math.min(retry * 2, 60_000);
      try {
        const response = await lyssnaAccountStream(path, abort.signal);
        // signed out, not a reviewer, or no such submission: asking again soon won't help
        if (!response || [401, 403, 404].includes(response.status)) wait = 60_000;
        else if (response.ok && response.body) {
          connected?.();
          wait = retry = 3_000;
          await readEvents(response.body, on, abort.signal);
        } else wait = Math.max(wait, Number(response.headers.get("Retry-After")) * 1_000 || 0);
      } catch { /* dropped: reconnect below */ }
      await pause(wait, abort.signal);
    }
  })();
  return () => abort.abort();
}

export const holderName = (holder: LockHolder) => holder.username ? `@${holder.username}` : "A deleted account";

/** Every review lock, kept current, while the queue is shown; null until the stream has sent them. Submissions
 *  decided or withdrawn elsewhere are reported so the queue can drop them. */
export function useQueueLocks(enabled: boolean, onClosed: (id: string) => void) {
  const [locks, setLocks] = useState<Record<string, ReviewLock> | null>(null);
  const closed = useRef(onClosed);
  closed.current = onClosed;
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
        if (!current) return current;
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
  const mineRef = useRef(mine);
  mineRef.current = mine;
  const closed = useRef(onClosed);
  closed.current = onClosed;
  const ours = !!lock && !!mine && lock.user.id === mine;
  held.current = ours;

  const take = async (lockId: string, takeover: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      const state: ReviewLockState = await takeReviewLock(lockId, takeover);
      if (open.current !== lockId) {
        // a lock that arrives after the reviewer left is given back
        if (state.ours) void releaseReviewLock(lockId).catch(() => {});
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
    const stop = watchLyssnaEvents(`/v1/submissions/${encodeURIComponent(id)}/review-lock/events`, (event, data) => {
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
      if (held.current) void releaseReviewLock(id).catch(() => {});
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
