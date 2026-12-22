import { useCallback, useEffect, useRef, useState } from "react";
import { lyssnaAccountRequest } from "../lyssna-account";
import type { PendingSubmission } from "../sync-queue";
import { isReviewerActivity, pendingReviews, reviewTimeline, type ReviewSubmission } from "./review-api";
import { useQueueLocks } from "./review-lock";
import { syncFeedbackChanged } from "./submission-feedback";

type Queue = { publicRows: PendingSubmission[]; reviews: ReviewSubmission[] };
const empty: Queue = { publicRows: [], reviews: [] };

async function loadQueue(account: string, reviewer: boolean, signal: AbortSignal): Promise<Queue> {
  if (reviewer) {
    const reviews = new Map<string, ReviewSubmission>();
    for (let offset = 0; ; offset += 200) {
      signal.throwIfAborted();
      const page = await pendingReviews(account, offset, 200);
      const previous = reviews.size;
      for (const item of page) reviews.set(item.id, item);
      if (page.length < 200 || previous === reviews.size) break;
    }
    return { publicRows: [], reviews: [...reviews.values()].sort((a, b) =>
      Number(b.priority) - Number(a.priority) ||
      Date.parse(a.priority_at ?? a.submitted_at) - Date.parse(b.priority_at ?? b.submitted_at) || a.id.localeCompare(b.id)) };
  }
  const rows = new Map<string, PendingSubmission>();
  let offset = 0;
  while (true) {
    signal.throwIfAborted();
    const response = await lyssnaAccountRequest(`/v1/submissions/pending?limit=100&offset=${offset}`, undefined, undefined, account, true);
    if (!response?.ok) throw new Error("Could not load the public queue.");
    const { submissions, total }: { submissions: PendingSubmission[]; total: number } = await response.json();
    const previous = rows.size;
    for (const item of submissions) rows.set(item.id, item);
    offset += submissions.length;
    if (previous === rows.size || offset >= total) break;
  }
  return { publicRows: [...rows.values()].reverse(), reviews: [] };
}

// The account history endpoint stops after 200 submissions. Only resolve pending
// rows older than that window, once per account session, one request at a time.
export function useOlderPending(rows: PendingSubmission[], history: Map<string, ReviewSubmission> | undefined,
  account: string, enabled: boolean) {
  const resolved = useRef(new Map<string, ReviewSubmission | null>());
  const [older, publish] = useState<ReviewSubmission[]>([]);
  useEffect(() => {
    if (!enabled || !history || history.size < 200) return;
    const cutoff = Math.min(...Array.from(history.values(), row => Date.parse(row.submitted_at)));
    const pending = rows.filter(row => Date.parse(row.submitted_at) <= cutoff && !history.has(row.id) && !resolved.current.has(row.id));
    let live = true;
    let timer: number;
    async function resolve() {
      const row = pending.shift();
      if (!row) return;
      try {
        const result = await lyssnaAccountRequest("/v1/submissions/" + encodeURIComponent(row.id), undefined, undefined, account, true);
        if (!live || !result || (!result.ok && result.status !== 404)) return;
        const item: ReviewSubmission | undefined = result.ok ? await result.json() : undefined;
        if (!live) return;
        const own = item?.submitter_id === account && item.status === "pending" ? item : null;
        resolved.current.set(row.id, own);
        if (own) publish(previous => [...previous, own]);
        if (pending.length) timer = window.setTimeout(resolve, 2000);
      } catch { /* Try again after the next refresh. */ }
    }
    if (pending.length) timer = window.setTimeout(resolve, 500);
    return () => { live = false; window.clearTimeout(timer); };
  }, [account, rows, history, enabled]);
  return older;
}

// Each cleared priority slot promotes the same submitter's oldest waiting entry.
// Public rows are anonymous. Treat each unknown submitter as a separate turn.
export function queuePositions(queue: Queue, owned: Map<string, ReviewSubmission>) {
  const rows = queue.reviews.length ? queue.reviews : queue.publicRows.map(item => owned.get(item.id) ?? {
    ...item, submitter_id: item.id, priority: true, priority_at: item.submitted_at,
  });
  const turns = rows.filter(row => row.priority).sort((a, b) =>
    Date.parse(a.priority_at ?? a.submitted_at) - Date.parse(b.priority_at ?? b.submitted_at));
  const waiting = new Map<string, typeof turns>();
  for (const row of rows) {
    if (row.priority) continue;
    const group = waiting.get(row.submitter_id) ?? [];
    group.push(row);
    waiting.set(row.submitter_id, group);
  }
  // A head awaiting changes may be outside the pending queue.
  const heads = new Set(turns.map(row => row.submitter_id));
  for (const [id, group] of waiting) if (!heads.has(id)) turns.push(group.shift()!);
  const positions = new Map<string, number>();
  for (const item of turns) {
    positions.set(item.id, positions.size + 1);
    const next = waiting.get(item.submitter_id)?.shift();
    if (next) turns.push(next);
  }
  return positions;
}

export function useClipboardQueue(account: string, reviewer: boolean, active: boolean, revision: number, latestNotification?: string) {
  const [queue, setQueue] = useState(empty);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);
  const [generation, setGeneration] = useState(0);
  const scheduled = useRef<number>(undefined);
  const invalidate = useCallback(() => {
    if (scheduled.current !== undefined) return;
    scheduled.current = window.setTimeout(() => {
      scheduled.current = undefined;
      setGeneration(value => value + 1);
    }, 1200);
  }, []);
  const last = useRef({ time: 0, generation: -1, revision: -1, reviewer });
  const enabled = active && visible;
  useEffect(() => {
    const visibility = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", invalidate);
    window.addEventListener(syncFeedbackChanged, invalidate);
    return () => {
      window.clearTimeout(scheduled.current);
      scheduled.current = undefined;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", invalidate);
      window.removeEventListener(syncFeedbackChanged, invalidate);
    };
  }, [invalidate]);
  const removePending = (id: string) => {
    setQueue(previous => ({ ...previous, reviews: previous.reviews.filter(item => item.id !== id) }));
  };
  const locks = useQueueLocks(enabled && reviewer, id => {
    removePending(id);
    invalidate();
  });
  const seen = useRef(latestNotification);
  useEffect(() => {
    if (latestNotification && seen.current && seen.current !== latestNotification) invalidate();
    seen.current = latestNotification;
  }, [latestNotification, invalidate]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    let delay = 90_000;
    async function update() {
      setLoading(true);
      try {
        const next = await loadQueue(account, reviewer, signal);
        if (signal.aborted) return;
        setQueue(next);
        setError("");
        last.current = { time: Date.now(), generation, revision, reviewer };
        delay = 90_000;
      } catch (err) {
        if (signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not refresh the queue.");
        delay = Math.min(delay * 2, 300_000);
      }
      setLoading(false);
      timer = window.setTimeout(update, delay);
    }
    const age = Date.now() - last.current.time;
    const changed = reviewer !== last.current.reviewer || generation !== last.current.generation || revision !== last.current.revision;
    timer = window.setTimeout(update, changed ? (age < 3000 ? 700 : 0) : age < 30_000 ? delay - age : 0);
    return () => { controller.abort(); window.clearTimeout(timer); setLoading(false); };
  }, [account, reviewer, enabled, generation, revision]);
  return { queue: reviewer === last.current.reviewer ? queue : empty, locks, loading, error, enabled, removePending };
}

// Keep activity flags and revision keys only. A visible refresh must not refetch every timeline.
type Activity = { revision?: string; checked: number; mine: boolean; any: boolean };
export function useClipboardActivity(rows: ReviewSubmission[], account: string, enabled: boolean) {
  const cache = useRef(new Map<string, Activity>());
  const [activity, publish] = useState(new Map<string, Activity>());
  useEffect(() => {
    if (!enabled) return;
    const ids = new Set(rows.map(row => row.id));
    for (const id of cache.current.keys()) if (!ids.has(id)) cache.current.delete(id);
    const pending = rows.filter(row => {
      if (row.submitter_id === account) return false;
      const entry = cache.current.get(row.id);
      return !entry || (!entry.mine && (row.head_revision_id !== entry.revision || Date.now() - entry.checked > 900_000));
    });
    let live = true;
    let timer: number;
    let failed = false;
    async function batch() {
      const group = pending.splice(0, 3);
      await Promise.all(group.map(async row => {
        try {
          const events = await reviewTimeline(row.id, account);
          if (!live) return;
          const actions = events.filter(event => event.actor_id && event.actor_id !== row.submitter_id && isReviewerActivity(event));
          cache.current.set(row.id, { revision: row.head_revision_id, checked: Date.now(),
            any: !!actions.length, mine: actions.some(event => event.actor_id === account) });
        } catch { failed = true; }
      }));
      if (!live) return;
      publish(new Map(cache.current));
      if (!failed && pending.length) timer = window.setTimeout(batch, 3000);
    }
    if (pending.length) timer = window.setTimeout(batch, 350);
    return () => { live = false; window.clearTimeout(timer); };
  }, [rows, account, enabled]);
  const remember = useCallback((id: string) => {
    cache.current.set(id, { checked: Date.now(), mine: true, any: true });
    publish(new Map(cache.current));
  }, []);
  return { activity, remember };
}
