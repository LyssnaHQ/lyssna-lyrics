import { ignoreFailure } from "../ignore-failure";
import { useCallback, useEffect, useRef, useState } from "react";
import { readActAs } from "../lyssna-act-as";
import type { LyssnaNotification } from "../lyssna-notifications";
import type { ReviewSubmission } from "./review-api";
import { reviewDecisionLabel } from "./review-timeline";
import { reviewHistory } from "./review-actions";
import { readReviewActivity, readReviewHistory, saveReviewActivity, saveReviewHistory, type ReviewHistorySnapshot } from "./review-history-storage";
import { isReviewerNotification } from "./submission-feedback";

// Lock and queue updates can reuse these sets until the notification snapshot changes.
export function reviewNotifications(entries: readonly LyssnaNotification[]) {
  const notified = new Set<string | undefined>();
  const replies = new Set<string>();
  for (const entry of entries) {
    const id = entry.payload?.submission_id;
    if (isReviewerNotification(entry)) notified.add(id);
    if (id && !entry.read && entry.kind === "submission.reply") replies.add(id);
  }
  return { notified, replies };
}

export function useReviewHistory(account: string | undefined, entries: readonly LyssnaNotification[]) {
  const [page, setPage] = useState<ReviewHistorySnapshot>();
  const [ready, setReady] = useState(!account);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string>();
  const pending = useRef(false);
  const lastRequestAt = useRef(-Infinity);
  const [activity, setActivity] = useState(() => readReviewActivity(account));

  const rememberActivity = useCallback((events: [string, number][]) => {
    setActivity(previous => {
      let next: Map<string, number> | undefined;
      for (const [id, at] of events) {
        if (!Number.isFinite(at) || at <= ((next ?? previous).get(id) ?? 0)) continue;
        (next ??= new Map(previous)).set(id, at);
      }
      return next ?? previous;
    });
  }, []);

  useEffect(() => {
    if (!account || readActAs()) return;
    const events: [string, number][] = [];
    for (const entry of entries) {
      const id = entry.payload?.submission_id;
      if (id && (entry.kind === "submission.reply" || entry.kind === "submission.comment" ||
        entry.kind === "submission.changes_requested" || entry.kind === "submission.edited")) {
        events.push([id, Date.parse(entry.created_at)]);
      }
    }
    if (events.length) rememberActivity(events);
  }, [account, entries, rememberActivity]);

  useEffect(() => { if (account) saveReviewActivity(account, activity); }, [account, activity]);

  useEffect(() => {
    if (!account) return;
    let active = true;
    void readReviewHistory(account).then(saved => {
      if (active) setPage(saved);
    }).catch(ignoreFailure).finally(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, [account]);

  useEffect(() => {
    if (account && ready && page) void saveReviewHistory(account, page).catch(ignoreFailure);
  }, [account, ready, page]);

  const load = useCallback(async (offset: number, limit: number) => {
    if (pending.current) return;
    pending.current = true;
    lastRequestAt.current = performance.now();
    setLoading(true);
    setFailed(undefined);
    try {
      const result = await reviewHistory(offset, limit);
      const checked = Date.now();
      setPage(previous => {
        const existing = offset ? previous : undefined;
        const checkedAt = new Map(existing?.checkedAt);
        const items = existing ? [...existing.items] : [];
        for (const item of result.items) {
          if (checkedAt.has(item.id)) continue;
          checkedAt.set(item.id, checked);
          items.push(item);
        }
        return { nextOffset: result.nextOffset, items, checkedAt, refreshedAt: existing?.refreshedAt ?? checked };
      });
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error));
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }, []);

  const remember = useCallback((submission: ReviewSubmission) => {
    const checked = Date.now();
    setPage(previous => {
      if (!previous) return previous;
      const reviewed = reviewDecisionLabel(submission.status);
      const items = previous.items.filter(item => item.id !== submission.id);
      if (reviewed) items.unshift(submission);
      if (!reviewed && items.length === previous.items.length) return previous;
      const checkedAt = new Map(previous.checkedAt);
      if (reviewed) checkedAt.set(submission.id, checked);
      else checkedAt.delete(submission.id);
      return { ...previous, items, checkedAt };
    });
  }, []);

  return { page, ready, loading, failed, load, remember, lastRequestAt, activity, rememberActivity };
}
