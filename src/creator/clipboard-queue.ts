import { indexById } from "../index-by-id";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { lyssnaAccountRequest } from "../lyssna-account";
import type { PendingSubmission } from "../queue-row";
import type { ReviewSubmission } from "./review-api";
import { reviewTimeline } from "./review-actions";
import { isReviewerActivity } from "./review-timeline";
import { readOpenReviews, removePendingReview, withoutReview } from "./pending-reviews";
import { useQueueLocks } from "./review-lock";
import { syncFeedbackChanged } from "./submission-feedback";

type Queue = { publicRows: PendingSubmission[]; reviews: ReviewSubmission[]; changes: ReviewSubmission[] };
const empty: Queue = { publicRows: [], reviews: [], changes: [] };

async function loadQueue(account: string, reviewer: boolean, signal: AbortSignal, maxAge: number): Promise<Queue> {
  if (reviewer) {
    const open = await readOpenReviews(account, maxAge);
    return {
      publicRows: [],
      reviews: open.filter(row => row.status === "pending"),
      changes: open.filter(row => row.status === "changes_requested" && row.submitter_id !== account),
    };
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
  return { publicRows: [...rows.values()].reverse(), reviews: [], changes: [] };
}

type HistoryWindow = { cutoff: number; resolved: Set<string> };

function historyWindow(history: Map<string, ReviewSubmission>): HistoryWindow {
  let cutoff = Infinity;
  for (const row of history.values()) cutoff = Math.min(cutoff, Date.parse(row.submitted_at));
  return { cutoff, resolved: new Set() };
}

// The account history endpoint stops after 200 submissions. Only resolve pending
// rows older than that window. Refresh owned positions when history updates.
export function useOlderPending(rows: (PendingSubmission | ReviewSubmission)[], history: Map<string, ReviewSubmission> | undefined,
  account: string, enabled: boolean) {
  const excluded = useMemo(() => new Set<string>(), [account]);
  const [checked] = useState(() => new WeakMap<Map<string, ReviewSubmission>, HistoryWindow>());
  const [older, publish] = useState<ReviewSubmission[]>([]);
  useEffect(() => {
    if (!enabled || !history || history.size < 200) return;
    let snapshot = checked.get(history);
    if (!snapshot) {
      snapshot = historyWindow(history);
      checked.set(history, snapshot);
    }
    const { cutoff, resolved } = snapshot;
    const pending = rows.filter(row => {
      if ("submitter_id" in row && row.submitter_id !== account) return false;
      return !history.has(row.id) && !excluded.has(row.id) && !resolved.has(row.id) && Date.parse(row.submitted_at) <= cutoff;
    });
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
        resolved.add(row.id);
        if (!own) excluded.add(row.id);
        if (item?.submitter_id === account) publish(previous => {
          if (!own) return withoutReview(previous, row.id);
          const next = previous.filter(item => item.id !== row.id);
          next.push(own);
          return next;
        });
        if (pending.length) timer = window.setTimeout(resolve, 2000);
      } catch { /* Try again after the next refresh. */ }
    }
    if (pending.length) timer = window.setTimeout(resolve, 500);
    return () => { live = false; window.clearTimeout(timer); };
  }, [account, rows, history, enabled, checked, excluded]);
  return useMemo(() => older.filter(item => item.submitter_id === account && rows.some(row => row.id === item.id)),
    [older, account, rows]);
}

// The history also contains finished submissions. Exclude them from the
// public list, retaining track metadata only for the user's own rows.
export function pendingQueue(rows: PendingSubmission[], history: Map<string, ReviewSubmission> | undefined, older: ReviewSubmission[]) {
  let owned = history;
  if (history && older.length) {
    owned = indexById(older);
    for (const [id, item] of history) owned.set(id, item);
  }
  const mine: ReviewSubmission[] = [];
  const byId = new Map<string, PendingSubmission>();
  if (!owned?.size) return { publicRows: rows, mine, byId };

  const publicRows: PendingSubmission[] = [];
  for (const row of rows) {
    const item = owned.get(row.id);
    if (!item) publicRows.push(row);
    else if (item.status === "pending") byId.set(row.id, row);
  }
  for (const row of owned.values()) if (row.status === "pending") mine.push(row);
  mine.sort((a, b) => (a.queue_position ?? Infinity) - (b.queue_position ?? Infinity) ||
    Date.parse(a.submitted_at) - Date.parse(b.submitted_at));
  return { publicRows, mine, byId };
}

export type PendingQueue = ReturnType<typeof pendingQueue>;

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
    removePendingReview(account, id);
    setQueue(previous => {
      const reviews = withoutReview(previous.reviews, id);
      if (reviews !== previous.reviews) return { ...previous, reviews };
      const changes = withoutReview(previous.changes, id);
      return changes === previous.changes ? previous : { ...previous, changes };
    });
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
        const next = await loadQueue(account, reviewer, signal, generation || revision ? 0 : 30_000);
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

// Keep activity flags and revision keys only. The panel fixes the account at mount.
// A missing flag means no reviewer acted, false means another reviewer, true means us.
function clipboardActivity() {
  const checks = new Map<string, { revision?: string; checked: number }>();
  const flags = new Map<string, boolean>();
  let changed = false;

  function remove(id: string) {
    if (flags.delete(id)) changed = true;
  }

  function record(id: string, mine?: boolean, revision?: string) {
    checks.set(id, { revision, checked: Date.now() });
    if (mine === undefined) remove(id);
    else if (flags.get(id) !== mine) {
      flags.set(id, mine);
      changed = true;
    }
  }

  function pending(rows: ReviewSubmission[], account: string) {
    const result: ReviewSubmission[] = [];
    const now = Date.now();
    let retained = 0;
    for (const row of rows) {
      const entry = checks.get(row.id);
      if (entry) retained++;
      if (row.submitter_id === account || flags.get(row.id)) continue;
      if (!entry || row.head_revision_id !== entry.revision || now - entry.checked > 900_000) result.push(row);
    }
    // The open queue is unique by ID. Only allocate a set when rows disappeared.
    if (retained !== checks.size) {
      const ids = new Set(rows.map(row => row.id));
      for (const id of checks.keys()) if (!ids.has(id)) {
        checks.delete(id);
        remove(id);
      }
    }
    return result;
  }

  function flush(publish: (snapshot: Map<string, boolean>) => void) {
    if (!changed) return;
    changed = false;
    publish(new Map(flags));
  }
  return { pending, record, flush };
}

export function useClipboardActivity(rows: ReviewSubmission[], account: string, enabled: boolean) {
  const [cache] = useState(clipboardActivity);
  const [activity, publish] = useState(() => new Map<string, boolean>());
  useEffect(() => {
    if (!enabled) return;
    const pending = cache.pending(rows, account);
    cache.flush(publish);
    let live = true;
    let timer: number;
    let failed = false;
    let offset = 0;
    async function batch() {
      const group = pending.slice(offset, offset + 3);
      offset += group.length;
      await Promise.all(group.map(async row => {
        try {
          const events = await reviewTimeline(row.id, account);
          if (!live) return;
          let mine: boolean | undefined;
          for (const event of events) {
            if (!event.actor_id || event.actor_id === row.submitter_id || !isReviewerActivity(event)) continue;
            mine = event.actor_id === account;
            if (mine) break;
          }
          cache.record(row.id, mine, row.head_revision_id);
        } catch { failed = true; }
      }));
      if (!live) return;
      cache.flush(publish);
      if (!failed && offset < pending.length) timer = window.setTimeout(batch, 3000);
    }
    if (pending.length) timer = window.setTimeout(batch, 350);
    return () => { live = false; window.clearTimeout(timer); };
  }, [rows, account, enabled, cache]);
  const remember = useCallback((id: string) => {
    cache.record(id, true);
    cache.flush(publish);
  }, [cache]);
  return { activity, remember };
}
