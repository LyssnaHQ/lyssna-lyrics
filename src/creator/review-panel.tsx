import { ClipboardSection, JumpMenu } from "../clipboard-section";
import { QueueRow, type PendingSubmission } from "../sync-queue";
import { SyncFeedback } from "../whats-new-panel";
import { isReviewerNotification, type SyncFeedbackList } from "./submission-feedback";
import { queuePositions, useClipboardActivity, useClipboardQueue } from "./clipboard-queue";
import { assistHints } from "./assist";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import {
  ArrowLeft,
  CircleCheck,
  CircleX,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  MessageCircle,
  MessageSquareWarning,
  Play,
  RefreshCw,
  SquarePen,
  X,
} from "lucide-react";
import { RestoreLines } from "./review-versions";
import { Dropdown } from "../dropdown";
import { FeedbackNotice } from "../feedback-notice";
import { appFontStyles } from "../font-settings";
import type { Host } from "../host";
import { cachedLyssnaProfile, lyssnaNeedsStaffAccess, subscribeLyssnaAccount } from "../lyssna-account";
import { readActAs, subscribeActAs } from "../lyssna-act-as";
import type { LyssnaNotifications } from "../lyssna-notifications";
import { parseLocalTtml } from "../local-lyrics";
import { refreshPublishedLyrics } from "../lyric-sources";
import { usePlayback } from "../playback";
import { watchReleaseToast } from "../release-notices";
import { readSettings } from "../settings";
import { readSidebarDetail, saveSidebarDetail } from "../sidebar-location";
import { spotifySongUri } from "../spotify-song";
import { TrackArtwork } from "../spotify-artwork";
import { SubmissionNotice, useSubmissionNotice } from "../submission-notice";
import { creatorTrackMeta } from "./track-metadata";
import { fromLyrics, joinHyphenated, progress, toTtml, withTrackMetadata } from "./ttml-creator-model";
import { draftSnapshot, parseDraft, watchDraft } from "./ttml-saves";
import { dismissSubmittedDraft } from "./ttml-working";
import type { Lyrics } from "./types";
import {
  readReviewDecisionDraft,
  readReviewDraftText,
  reviewDraftKeys,
  reviewNoteLimit,
  saveReviewDraftText,
  type ReviewDecisionDraft,
} from "./review-draft-storage";
import { applySongDraftToReview, matchesReview, resumeReviewLines, reviewMetadata, reviewTtmlWithEdits, type ReviewDraft, type ReviewEditor, type ReviewOpen, type ReviewPreview } from "./review-editor";
import { ignoredReviews, ignoreReasons } from "./review-ignore";
import { useReviewLock, type ReviewLockView } from "./review-lock";
import { readReviewActivity, readReviewHistory, saveReviewActivity, saveReviewHistory, type ReviewHistorySnapshot } from "./review-history-storage";
import { formatReviewQuote, type ReviewQuote } from "./review-quotes";
import { ReviewThread, ReviewUsername } from "./review-thread";
import { SongSheetScope } from "../song-sheet";
import { useReviewTrack } from "./use-review-track";
import { useEmojiShortcodes } from "./emoji-shortcodes";
import {
  GRADES,
  REJECT_REASONS,
  addReviewComment,
  decideReview,
  diffLines,
  editKinds,
  isReviewDecision,
  isSelfApprovedSubmission,
  reviewComments,
  reviewDecisionLabel,
  reviewHistory,
  canReview,
  reviewSubmission,
  reviewTimeline,
  revisionTtml,
  submitReviewEdit,
  restoreReviewLine,
  reviewVersions,
  type RestoreLine,
  timelineComments,
  type DiffRow,
  type EditKind,
  type ReviewAction,
  type ReviewComment,
  type LockHolder,
  type ReviewLock,
  type ReviewTrack,
  type ReviewSubmission,
  type ReviewTimelineEvent,
} from "./review-api";

const ago = (at: string | number) => {
  const minutes = Math.max(0, (Date.now() - (typeof at === "number" ? at : Date.parse(at))) / 60000);
  if (minutes < 60) return `${Math.round(minutes)}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / 60 / 24)}d ago`;
};
const submitterRoles = ["Lysnner", "Syncer", "Regular", "Trusted"];
const submitterRole = (submission: ReviewSubmission) => submitterRoles[submission.submitter_tier] ?? "Unknown role";
const reviewQuoteType = "application/x-lyssna-review-quote";

const noPublicRows: PendingSubmission[] = [];
const historyEntryMaxAge = 5 * 60_000;
const historyRequestInterval = 650;
const skeletonRowHeight = 76;
const historySkeletonRows = 8;

const reviewTime = (submission: ReviewSubmission) => Date.parse(submission.decided_at ?? submission.submitted_at);
const activityTime = (submission: ReviewSubmission, activity: Map<string, number>) =>
  submission.status === "changes_requested"
    ? Math.max(Date.parse(submission.last_activity_at ?? "") || 0, activity.get(submission.id) ?? 0)
    : 0;

function useReviewHistory(account: string | undefined, notifications: LyssnaNotifications) {
  const [page, setPage] = useState<ReviewHistorySnapshot>();
  const [ready, setReady] = useState(!account);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string>();
  const pending = useRef(false);
  const lastRequestAt = useRef(-Infinity);
  const [activity, setActivity] = useState(() => readReviewActivity(account));
  const { entries } = useSyncExternalStore(notifications.subscribe, notifications.snapshot);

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
    rememberActivity(entries.flatMap(entry => {
      const id = entry.payload?.submission_id;
      if (id && (entry.kind === "submission.reply" || entry.kind === "submission.comment" ||
        entry.kind === "submission.changes_requested" || entry.kind === "submission.edited")) {
        return [[id, Date.parse(entry.created_at)] as [string, number]];
      }
      return [];
    }));
  }, [account, entries, rememberActivity]);

  useEffect(() => { if (account) saveReviewActivity(account, activity); }, [account, activity]);

  useEffect(() => {
    if (!account) return;
    let active = true;
    void readReviewHistory(account).then(saved => {
      if (active) setPage(saved);
    }).catch(() => {}).finally(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, [account]);

  useEffect(() => {
    if (account && ready && page) void saveReviewHistory(account, page).catch(() => {});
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

function ReviewSkeleton({ rows, loading = true }: { rows: number; loading?: boolean }) {
  return (
    <div className="review-skeleton" role={loading ? "status" : undefined} aria-label={loading ? "Loading submissions" : undefined}>
      <ul className="review-list" aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => (
          <li key={index}>
            <span className="review-cover" />
            <span className="review-skeleton-lines"><span /><span /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReviewList({ host, active, onPick, historyCache, queueItems, locks, activity, replies }: {
  replies?: ReadonlySet<string>;
  host: Host;
  active: boolean;
  onPick: (submission: ReviewSubmission) => void;
  historyCache: ReturnType<typeof useReviewHistory>;
  queueItems?: ReviewSubmission[];
  locks?: Record<string, ReviewLock> | null;
  activity?: Map<string, { any: boolean }>;
}) {
  const [opening, setOpening] = useState<string>();
  const [openError, setOpenError] = useState<string>();
  const ignored = useSyncExternalStore(ignoredReviews.subscribe, ignoredReviews.all);
  const [showIgnored, setShowIgnored] = useState(false);
  const [ignoreInstrumentals, setIgnoreInstrumentals] = useState(true);
  const [ignoreSelfApproved, setIgnoreSelfApproved] = useState(true);
  const [options, setOptions] = useState<{ item: ReviewSubmission; button: HTMLButtonElement }>();
  const menu = useRef<HTMLDivElement>(null);
  const listEnd = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const history = !queueItems;
  const { load: loadHistory, lastRequestAt, ready: historyReady } = historyCache;
  const nextOffset = history ? historyCache.page?.nextOffset : undefined;
  const items = history ? historyCache.page?.items : queueItems;
  const loading = history ? !historyReady || historyCache.loading : false;
  const failed = history ? historyCache.failed : undefined;
  const hidden = items?.filter(item => ignored.has(item.id)).length ?? 0;
  const historyItems = history ? historyCache.page?.items : undefined;
  const visibleHistory = useMemo(() => historyItems?.filter(item => {
    if (ignoreInstrumentals && item.instrumental) return false;
    return !ignoreSelfApproved || !isSelfApprovedSubmission(item);
  }).sort((a, b) => Math.max(reviewTime(b), activityTime(b, historyCache.activity)) -
    Math.max(reviewTime(a), activityTime(a, historyCache.activity))),
  [historyItems, ignoreInstrumentals, ignoreSelfApproved, historyCache.activity]);
  const visible = history ? visibleHistory : showIgnored ? items : items?.filter(item => !ignored.has(item.id));
  const historyFiltered = ignoreInstrumentals || ignoreSelfApproved;
  const historyOffset = history && !items ? 0 : nextOffset;
  const historyStart = useRef<HTMLDivElement>(null);
  const refreshedAt = historyCache.page?.refreshedAt ?? 0;
  useEffect(() => {
    const target = historyStart.current;
    if (!active || !history || !historyReady || !target || failed || !items) return;
    let visible = false;
    const refreshStale = () => {
      if (visible && !document.hidden && Date.now() - refreshedAt > historyEntryMaxAge) void loadHistory(0, 120);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refreshStale();
    }, { root: target.closest(".review-panel") });
    observer.observe(target);
    const timer = window.setInterval(refreshStale, 60_000);
    return () => { observer.disconnect(); window.clearInterval(timer); };
  }, [active, history, historyReady, failed, items, refreshedAt, loadHistory]);
  const matchCount = visible?.length ?? 0;
  const historyPageSize = useCallback((height: number, offset: number) => {
    const rowsNeeded = Math.max(historySkeletonRows, Math.ceil(height / skeletonRowHeight));
    const estimatedMatchRate = ignoreSelfApproved ? 0.075 : 0.5;
    const matchRate = offset ? Math.min(1, matchCount / offset) : estimatedMatchRate;
    return Math.min(200, Math.ceil(rowsNeeded / Math.max(0.01, matchRate)));
  }, [ignoreSelfApproved, matchCount]);
  const emptyMessage = history
    ? (historyFiltered ? "No matching submissions." : "No reviewed submissions.")
    : (hidden ? "No unignored submissions here." : "Nothing waiting here.");
  useLayoutEffect(() => {
    const element = menu.current;
    if (!options || !element) return;
    const position = () => {
      const box = options.button.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = element;
      element.style.left = `${Math.max(8, Math.min(box.right - width, window.innerWidth - width - 8))}px`;
      element.style.top = `${Math.max(8, box.bottom + height + 12 <= window.innerHeight
        ? box.bottom + 4 : box.top - height - 4)}px`;
    };
    element.showPopover({ source: options.button });
    position();
    element.querySelector("button")?.focus({ preventScroll: true });
    const scroller = options.button.closest(".review-panel");
    scroller?.addEventListener("scroll", position, { passive: true });
    window.addEventListener("resize", position);
    return () => {
      scroller?.removeEventListener("scroll", position);
      window.removeEventListener("resize", position);
      element.hidePopover();
    };
  }, [options]);
  useEffect(() => { if (!active) { request.current++; setOpening(undefined); setOptions(undefined); } }, [active]);
  useLayoutEffect(() => {
    const end = listEnd.current;
    const root = end?.closest<HTMLElement>(".review-panel");
    if (!active || !end || !root || failed || loading || opening || historyOffset === undefined) return;
    let timer: number | undefined;
    const remainingHeight = () => {
      if (document.hidden || !end.isConnected) return 0;
      const panel = root.getBoundingClientRect();
      const listBottom = end.getBoundingClientRect().top;
      const viewportBottom = Math.min(panel.top + root.clientHeight, window.innerHeight);
      return Math.max(0, Math.floor(viewportBottom - Math.max(panel.top, listBottom)));
    };
    const measure = () => {
      const height = remainingHeight();
      if (!height) {
        window.clearTimeout(timer);
        timer = undefined;
      } else if (timer === undefined) {
        // Pace consecutive requests when an entire page is filtered out.
        const delay = Math.max(0, historyRequestInterval - (performance.now() - lastRequestAt.current));
        timer = window.setTimeout(() => {
          timer = undefined;
          const available = remainingHeight();
          if (available) void loadHistory(historyOffset, historyPageSize(available, historyOffset));
        }, delay);
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    if (end.parentElement) observer.observe(end.parentElement);
    root.addEventListener("scroll", measure, { passive: true });
    document.addEventListener("visibilitychange", measure);
    measure();
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      root.removeEventListener("scroll", measure);
      document.removeEventListener("visibilitychange", measure);
    };
  }, [active, historyOffset, loading, failed, opening, loadHistory, lastRequestAt, historyPageSize]);
  async function pick(item: ReviewSubmission) {
    if (opening) return;
    setOpenError(undefined);
    const checkedAt = historyCache.page?.checkedAt.get(item.id);
    if (history && checkedAt !== undefined && Date.now() - checkedAt < historyEntryMaxAge) {
      onPick(item);
      return;
    }
    const id = ++request.current;
    setOpening(item.id);
    try {
      const latest = await reviewSubmission(item.id);
      if (request.current === id) {
        historyCache.remember(latest);
        onPick(latest);
      }
    } catch (error) {
      if (request.current === id) setOpenError(String(error));
    } finally {
      if (request.current === id) setOpening(undefined);
    }
  }
  return (
    <>
      <div className="review-queue">
        {history && (
          <div ref={historyStart} className="review-history-filters" role="group" aria-label="History filters">
            <label>
              <input className="toggle" type="checkbox" role="switch" checked={ignoreInstrumentals} onChange={event => setIgnoreInstrumentals(event.currentTarget.checked)} />
              Ignore instrumentals
            </label>
            <label>
              <input className="toggle" type="checkbox" role="switch" checked={ignoreSelfApproved} onChange={event => setIgnoreSelfApproved(event.currentTarget.checked)} />
              Ignore self-approved
            </label>
          </div>
        )}
        {openError && <p className="review-empty" role="alert">{openError}</p>}
        {failed && <p className="review-empty" role="alert">{failed}</p>}
        {items && nextOffset === undefined && !visible?.length && <p className="review-empty">{emptyMessage}</p>}
        {!!visible?.length && (
          <ul className="review-list">
            {visible.map(item => {
              const reason = history ? undefined : ignored.get(item.id);
              return (
                <li key={item.id} className={reason ? "review-ignored" : undefined}>
                  <div className="review-pick" aria-busy={opening === item.id}>
                    <button className="review-open" aria-label={`Review ${item.song_title}`} disabled={!!opening} onClick={() => void pick(item)} />
                    <ReviewSongRow host={host} submission={item} ignored={reason} showDecision={history} unreadReply={replies?.has(item.id)}
                      activity={history ? activityTime(item, historyCache.activity) : 0} interacted={activity?.get(item.id)?.any}
                      lock={locks ? locks[item.id] : item.review_lock} />
                  </div>
                  {!history && <button type="button" className="review-more" disabled={!!opening}
                    title="Submission options" aria-label={`Options for ${item.song_title}`}
                    aria-expanded={options?.item.id === item.id}
                    onClick={event => {
                      if (options?.item.id === item.id) menu.current?.hidePopover();
                      else setOptions({ item, button: event.currentTarget });
                    }}>
                    <Ellipsis size={16} />
                  </button>}
                </li>
              );
            })}
          </ul>
        )}
        {!history && hidden > 0 && (
          <button type="button" className="review-show-ignored" aria-pressed={showIgnored} onClick={() => setShowIgnored(!showIgnored)}>
            {showIgnored ? <EyeOff size={14} /> : <Eye size={14} />}
            {showIgnored ? "Hide ignored" : `Show ${hidden} ignored`}
          </button>
        )}
        {!failed && !history && (!items || loading) && <ReviewSkeleton rows={5} />}
        {history && !failed && (!items || loading || nextOffset !== undefined) && (
          <div className="review-list-end" ref={listEnd}>
            <ReviewSkeleton rows={historySkeletonRows} loading={loading} />
          </div>
        )}
      </div>
      {options && (
        <div ref={menu} className="review-options" popover="auto" role="group" aria-label="Submission options"
          onToggle={event => {
            if (event.newState === "closed" && !event.currentTarget.matches(":popover-open")) setOptions(undefined);
          }}
          onKeyDown={event => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            event.currentTarget.hidePopover();
          }}>
          {ignored.has(options.item.id) ? (
            <button type="button" onClick={() => {
              menu.current?.hidePopover();
              ignoredReviews.restore(options.item.id);
            }}>Stop ignoring</button>
          ) : (
            <>
              <button type="button" onClick={() => {
                menu.current?.hidePopover();
                ignoredReviews.ignore(options.item.id);
              }}>Ignore</button>
              {ignoreReasons.map(reason => (
                <button type="button" key={reason} onClick={() => {
                  menu.current?.hidePopover();
                  ignoredReviews.ignore(options.item.id, reason);
                }}>{reason}</button>
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}

function HolderFace({ holder }: { holder: LockHolder }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="review-holder-face" aria-hidden="true">
      {holder.avatar_url && !broken
        ? <img src={holder.avatar_url} alt="" onError={() => setBroken(true)} />
        : (holder.username || "?").charAt(0).toUpperCase()}
    </span>
  );
}

function ReviewSongRow({ interacted, host, submission, ignored, showDecision, activity, lock, unreadReply }: {
  unreadReply?: boolean;
  interacted?: boolean; host: Host; submission: ReviewSubmission; ignored?: string; showDecision: boolean; activity: number; lock?: ReviewLock;
}) {
  const row = useRef<HTMLSpanElement>(null);
  const track = useReviewTrack(host, submission, row);
  const decision = showDecision ? reviewDecisionLabel(submission.status) : undefined;
  return (
    <>
      {showDecision && !track ? <span className="review-cover review-cover-pending" aria-hidden="true" />
        : <TrackArtwork className="review-cover" src={track?.cover} />}
      <span className="review-song" ref={row}>
        <strong title={submission.song_title}>{submission.song_title}</strong>
        {track?.artists && <span>{track.artists}</span>}
        <small className="review-byline">
          {submission.instrumental ? "Instrumental" : submission.kind === "edit" ? "Edit" : "New"} · <ReviewUsername username={submission.submitter_name} /> ·{" "}
          <span>{submitterRole(submission)} · {ago(submission.submitted_at)}</span>
          {submission.major_rewrite
            ? " · Major rewrite"
            : submission.light_review
              ? " · Light review"
              : ""}
        </small>
        {!showDecision && submission.status === "changes_requested" && <small className="review-history-decision">
          {unreadReply && "Unread reply. "}{submission.priority ? "Holds priority slot" : "In backlog"}
        </small>}
        {decision && <small className="review-history-decision">
          {decision}{activity > reviewTime(submission) ? ` · Active ${ago(activity)}` :
            submission.decided_at && ` · ${ago(submission.decided_at)}`}
        </small>}
        {!showDecision && lock && (
          <small className="review-holder"><HolderFace holder={lock.user} />
            {lock.user.id === cachedLyssnaProfile()?.id ? "You're reviewing" : <>
              <span className="review-holder-name" title={lock.user.username}><ReviewUsername username={lock.user.username} fallback="A deleted account" /></span>
              <span>is reviewing</span>
            </>}
          </small>
        )}
        {ignored && <small>{ignored === "Ignored" ? ignored : `Ignored: ${ignored}`}</small>}
      </span>
      {interacted && <span className="review-interaction" role="img"
        title="A reviewer commented, edited lyrics or made a decision" aria-label="Prior reviewer activity">
        <MessageCircle size={14} aria-hidden="true" />
      </span>}
    </>
  );
}

export function ReviewPanel({ host, editor, notifications, active, preview, notificationSubmission, onPlay, onOpen, onClose,
  onFeedbackPlay, onFeedbackReview, onReviewed, onDismissPreview }: {
  host: Host;
  editor: ReviewEditor;
  notifications: LyssnaNotifications;
  active: boolean;
  preview?: ReviewPreview;
  notificationSubmission?: ReviewSubmission;
  onPlay(uri: string, preview?: ReviewPreview, positionMs?: number, switchingVersion?: boolean): void;
  onOpen(open: ReviewOpen): void;
  onClose(): void;
  onFeedbackPlay(uri: string, ms?: number): Promise<void>;
  onFeedbackReview(id: string, signal: AbortSignal): Promise<void>;
  onReviewed(id: string): void;
  onDismissPreview(): void;
}) {
  const [picked, setPicked] = useState(notificationSubmission);
  const [account] = useState(() => cachedLyssnaProfile()?.id ?? "");
  const [savedDetail, setSavedDetail] = useState(() => !notificationSubmission && !readActAs() && !lyssnaNeedsStaffAccess(false) && canReview(cachedLyssnaProfile()?.role) ? readSidebarDetail("review", account) : undefined);
  const [revision, bump] = useState(0);
  const onRefresh = useCallback(() => bump(value => value + 1), []);
  const [actingAs, setActingAs] = useState(readActAs);
  useEffect(() => subscribeActAs(() => setActingAs(readActAs())), []);
  const needsAccess = useSyncExternalStore(subscribeLyssnaAccount, () => lyssnaNeedsStaffAccess(false));
  const staff = canReview(cachedLyssnaProfile()?.role);
  const reviewer = !actingAs && staff && !needsAccess;
  const { entries, before, unread } = useSyncExternalStore(notifications.subscribe, notifications.snapshot);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const listActive = active && !picked && !savedDetail;
  const { queue, locks, loading, enabled, error, removePending } = useClipboardQueue(account, reviewer,
    listActive && !feedbackOpen && !!account && !actingAs, revision, entries[0]?.id);
  const { activity, remember } = useClipboardActivity(queue.reviews, account, enabled && reviewer);
  const ignored = useSyncExternalStore(ignoredReviews.subscribe, ignoredReviews.all);
  const sections = useMemo(() => {
    const followUps: ReviewSubmission[] = [];
    const priority: ReviewSubmission[] = [];
    const backlog: ReviewSubmission[] = [];
    const notified = new Set(entries.filter(isReviewerNotification).map(entry => entry.payload?.submission_id));
    const replies = new Set<string>();
    for (const entry of entries) {
      if (!entry.read && entry.kind === "submission.reply" && entry.payload?.submission_id)
        replies.add(entry.payload.submission_id);
    }
    const changes = [...queue.changes].sort((a, b) => Number(replies.has(b.id)) - Number(replies.has(a.id)));
    for (const item of queue.reviews) {
      if (!reviewer || item.submitter_id === account) continue;
      const lock = locks ? locks[item.id] : item.review_lock;
      const started = lock ? lock.user.id === account : activity.get(item.id)?.mine || notified.has(item.id);
      if (started && !ignored.has(item.id)) followUps.push(item);
      else (item.priority ? priority : backlog).push(item);
    }
    return { followUps, priority, backlog, changes, replies };
  }, [queue, activity, account, entries, locks, ignored, reviewer]);
  const historyCache = useReviewHistory(reviewer ? account : undefined, notifications);
  const [notice, setNotice] = useState("");
  const { notice: decisionNotice, show: showDecisionNotice } = useSubmissionNotice(window);
  const { track, playing } = usePlayback(host);
  const draft = useSyncExternalStore(editor.subscribe, editor.draft);
  const opening = useSyncExternalStore(editor.subscribe, editor.request);
  const trackUri = track ? spotifySongUri(track.id) : undefined;
  // The lock is held while the submission is in front of the reviewer: in the panel, the editor or the preview.
  const deciding = useRef(false);
  const reviewing = !!picked && (
    active || (!!draft?.open && matchesReview(draft.submission, picked)) ||
    (preview?.uri === trackUri && matchesReview(preview?.submission, picked))
  );
  const reviewTrack = useReviewTrack(host, picked);
  const playingIt = playing && !!trackUri && trackUri === reviewTrack?.uri;
  const availability = useReviewAvailability(host, reviewing ? reviewTrack?.uri : undefined, playingIt);
  const lock = useReviewLock(picked, reviewing && picked?.status === "pending" && availability?.playable === true, () => {
    if (deciding.current) return;
    setNotice("Someone else decided this submission, or it was withdrawn.");
    onRefresh();
    back();
  });
  const panel = useRef<HTMLElement>(null);
  const historyScroll = useRef(0);
  const selectReview = useCallback((submission: ReviewSubmission, viaFeedback = false) => {
    deciding.current = false;
    setNotice("");
    setSavedDetail(undefined);
    setPicked(submission);
    saveSidebarDetail("review", account, { id: submission.id, fromFeedback: viaFeedback });
  }, [account]);
  useLayoutEffect(() => {
    if (notificationSubmission) selectReview(notificationSubmission, true);
  }, [notificationSubmission, selectReview]);
  useEffect(() => {
    if (!active || !savedDetail || !account || cachedLyssnaProfile()?.id !== account) return;
    let live = true;
    void reviewSubmission(savedDetail.id, account).then(submission => {
      if (live && cachedLyssnaProfile()?.id === account) selectReview(submission, savedDetail.fromFeedback);
    }, () => {
      if (!live || cachedLyssnaProfile()?.id !== account) return;
      setSavedDetail(undefined);
      setNotice("Couldn’t reopen the last submission.");
    });
    return () => { live = false; };
  }, [active, savedDetail, account, selectReview]);
  useLayoutEffect(() => {
    if (active) panel.current?.focus({ preventScroll: true });
  }, [active]);
  useLayoutEffect(() => {
    const scroller = panel.current;
    const surface = scroller?.parentElement;
    if (!active || !scroller || !surface) return;
    let toast: HTMLElement | undefined;
    const update = () => {
      const bounds = surface.getBoundingClientRect();
      const notice = toast?.getBoundingClientRect();
      const overlaps = notice && notice.left < bounds.right && notice.right > bounds.left &&
        notice.top < bounds.bottom && notice.bottom > bounds.top;
      const clearance = overlaps ? Math.min(bounds.bottom - notice.top + 8, Math.max(0, bounds.height - 96)) : 0;
      const value = clearance > 0 ? `${Math.ceil(clearance)}px` : "";
      if (surface.style.getPropertyValue("--review-toast-clearance") === value) return;
      const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 2;
      if (value) surface.style.setProperty("--review-toast-clearance", value);
      else surface.style.removeProperty("--review-toast-clearance");
      if (atEnd) scroller.scrollTop = scroller.scrollHeight;
    };
    const stop = watchReleaseToast(element => { toast = element; update(); });
    const resize = new ResizeObserver(update);
    resize.observe(surface);
    return () => {
      stop();
      resize.disconnect();
      surface.style.removeProperty("--review-toast-clearance");
    };
  }, [active]);
  useLayoutEffect(() => {
    if (active && panel.current) panel.current.scrollTop = !picked ? historyScroll.current : 0;
  }, [active, picked]);
  const back = () => {
    const request = editor.request();
    if (request && request.submission.id === picked?.id) editor.cancel(request);
    onDismissPreview();
    saveSidebarDetail("review", account);
    setPicked(undefined);
  };
  const resetScroll = useCallback(() => { if (panel.current) panel.current.scrollTop = 0; }, []);
  const pick = (submission: ReviewSubmission) => {
    historyScroll.current = panel.current?.scrollTop ?? 0;
    selectReview(submission);
  };
  function reviewSection(title: string, rows: ReviewSubmission[]) {
    return <ClipboardSection title={title} count={rows.length}>
      <ReviewList host={host} active={listActive} historyCache={historyCache} onPick={pick}
        queueItems={rows} locks={locks} activity={activity} />
    </ClipboardSection>;
  }

  function queueSections(list: SyncFeedbackList | undefined, open: (id: string) => void) {
    if (actingAs) return null;
    const owned = new Map(list?.owned);
    for (const row of queue.reviews) if (row.submitter_id === account) owned.set(row.id, row);
    const positions = queuePositions(queue, owned);
    const publicRows = queue.publicRows.filter(item => !owned.has(item.id));
    const byId = new Map(queue.publicRows.map(row => [row.id, row]));
    const mine = [...owned.values()].filter(item => item.status === "pending" && positions.has(item.id))
      .sort((a, b) => positions.get(a.id)! - positions.get(b.id)!);
    const play = (uri: string) => void onFeedbackPlay(uri).catch(error => host.notifyError(String(error)));
    return <>
      {staff && needsAccess && <p className="review-empty">Choose Connect staff access in Account to see reviewer sections.</p>}
      {error && <p className="review-empty" role="alert">{error}</p>}
      {loading && !positions.size && <ReviewSkeleton rows={3} />}
      {reviewer && !!sections.followUps.length && reviewSection("Reviews to Check", sections.followUps)}
      {!!mine.length && <ClipboardSection title="Your Pending Reviews" count={mine.length}>
        <div className="whats-new-pane">
          <p className="review-empty">{reviewer ? "Estimated by priority rotation." :
            "Estimated from submission times and your priority rotation. Other submitters are anonymous."}</p>
          <ul className="review-list">{mine.map(row => {
            const item: PendingSubmission = byId.get(row.id) ?? { id: row.id, song_id: row.song_id,
              submitted_at: row.submitted_at, title: row.song_title, artists: [],
              spotify_id: row.proposed_links?.find(link => link.platform === "spotify")?.external_id };
            return <QueueRow key={item.id} host={host} item={item} onPlay={play} position={positions.get(row.id)}>
              <button type="button" className="review-icon" aria-label={`Open feedback for ${item.title}`}
                title="Open submission" onClick={() => open(item.id)}><MessageCircle size={16} /></button>
            </QueueRow>;
          })}</ul>
        </div>
      </ClipboardSection>}
      {reviewer ? <>
        {reviewSection("Priority", sections.priority)}
        {!!sections.changes.length && <ClipboardSection title="Changes Requested" count={sections.changes.length} collapsed>
          <p className="review-empty">Each submitter has one priority slot. Requesting changes keeps that slot occupied.</p>
          <ReviewList host={host} active={listActive} historyCache={historyCache} onPick={pick}
            queueItems={sections.changes} replies={sections.replies} />
        </ClipboardSection>}
        {reviewSection("Backlog", sections.backlog)}
      </> : <ClipboardSection title="Public Queue" count={publicRows.length}>
        <div className="whats-new-pane">
          {publicRows.length ? <ul className="review-list">{publicRows.map(item =>
            <QueueRow key={item.id} host={host} item={item} onPlay={play} />)}</ul>
            : !loading && !error && <p className="review-empty">No other submissions waiting.</p>}
        </div>
      </ClipboardSection>}
    </>;
  }
  const noticeSettings = decisionNotice && readSettings();
  const fullscreen = document.fullscreenElement;
  return (
    <SongSheetScope container={fullscreen instanceof HTMLElement ? fullscreen : document.body}>
    <aside className={picked ? "review-panel" : "review-panel whats-new-panel"} aria-label="Lyssna clipboard" ref={panel} tabIndex={-1}>
      {active && savedDetail && <p className="review-notice" role="status">Reopening submission…</p>}
      <div hidden={!listActive} className="clipboard">
        <header className="review-head">
          <h3>Lyssna</h3>
          {!feedbackOpen && <JumpMenu />}
          {!feedbackOpen && <button className="review-icon" title="Refresh clipboard" aria-label="Refresh clipboard"
            disabled={loading} aria-busy={loading} onClick={onRefresh}><RefreshCw size={15} /></button>}
          <button className="review-icon" title="Close" aria-label="Close clipboard" onClick={onClose}><X size={17} /></button>
        </header>
        <SyncFeedback publicRows={enabled ? queue.publicRows : noPublicRows} key={actingAs?.id ?? "self"} host={host} active={listActive} actingAs={actingAs}
          notifications={notifications} entries={entries} hasOlder={!!before} unreadCount={unread} revision={revision}
          onDetail={setFeedbackOpen} onEdit={onOpen} onReview={onFeedbackReview} onPlay={onFeedbackPlay} resetScroll={resetScroll}
          footer={<>
            {reviewer && <ClipboardSection title="Review History" collapsed
              refreshing={historyCache.loading || !historyCache.ready} onRefresh={() => void historyCache.load(0, 120)}>
              <ReviewList host={host} active={listActive} historyCache={historyCache} onPick={pick} />
            </ClipboardSection>}
          </>}>
          {queueSections}
        </SyncFeedback>
      </div>
      {picked && (
        <ReviewDetail key={`${picked.id}:${picked.head_revision_id}:${picked.status}`}
          account={account} host={host} editor={editor} active={active} submission={picked}
          displayed={matchesReview(preview?.submission, picked) ? preview : undefined}
          track={reviewTrack} playingIt={playingIt} availability={availability}
          draft={draft}
          lock={lock}
          onDeciding={(value) => { deciding.current = value; }}
          opening={opening?.submission.id === picked.id}
          onPlay={onPlay} onOpen={onOpen} onClose={onClose} onBack={back}
          backLabel="Back to clipboard" onParticipation={remember}
          onSubmissionChanged={submission => {
            historyCache.remember(submission);
            if (submission.status !== "pending") removePending(submission.id);
          }}
          onRevision={updated => {
            historyCache.remember(updated);
            onDismissPreview();
            setPicked(current => current?.id === updated.id ? updated : current);
            onRefresh();
          }}
          onActivity={historyCache.rememberActivity}
          onReviewed={onReviewed}
          onDecided={(message, approved) => {
            setNotice("");
            showDecisionNotice({ approved, message });
            onRefresh();
            back();
          }} onRefresh={onRefresh} />
      )}
      {notice && <p className="review-notice" role="status">{notice}</p>}
      {decisionNotice && noticeSettings && <SubmissionNotice key={decisionNotice.id} feedback={decisionNotice.feedback} celebrate
        style={appFontStyles(noticeSettings)} reduceMotion={noticeSettings.reduce_motion}
        container={fullscreen instanceof HTMLElement ? fullscreen : document.body} />}
    </aside>
    </SongSheetScope>
  );
}

/** Who is reviewing an open submission, with the button to take it, take it over or let it go. */
function ReviewLockBar({ view }: { view: ReviewLockView }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 4_000);
    return () => window.clearTimeout(timer);
  }, [armed]);
  const { lock } = view;
  return (
    <div className="review-lock" data-state={!lock ? "free" : view.ours ? "ours" : "theirs"}>
      {lock && <HolderFace holder={lock.user} />}
      <p>
        {!lock ? "Nobody is reviewing this right now."
          : view.ours ? "You’re reviewing this. Other reviewers see it until you leave it or release it."
          : <><ReviewUsername username={lock.user.username} fallback="A deleted account" /> started reviewing this {ago(lock.taken_at)}.{!view.canTakeOver && " An admin has barred your account from taking over reviews."}</>}
      </p>
      {!lock ? <button disabled={view.busy} onClick={view.take}>Review this</button>
        : view.ours ? <button disabled={view.busy} onClick={view.release}>Release</button>
        : view.canTakeOver && <button disabled={view.busy} onClick={() => {
          // two clicks, so a takeover is never an accident
          if (!armed) return setArmed(true);
          setArmed(false);
          view.takeOver();
        }}>{armed ? "Click again to take over" : "Take over"}</button>}
      {(view.lost || view.error) && <p className="review-lock-notice" role="alert">{view.lost ?? view.error}</p>}
    </div>
  );
}


type ReviewAvailability = { uri: string; playable?: boolean; restriction?: string };

function useReviewAvailability(host: Host, uri: string | undefined, playing: boolean) {
  const [result, setResult] = useState<ReviewAvailability>();
  useEffect(() => {
    setResult(undefined);
    if (!uri) return;
    let live = true;
    void host.trackPlayability(uri).catch(() => undefined).then(status => {
      if (!live) return;
      const restriction = status?.playable !== false ? undefined
        : status.reason === "COUNTRY_RESTRICTED"
          ? "This recording is unavailable on Spotify in your region."
          : status.reason === "EXPLICIT_CONTENT"
            ? "Spotify's explicit content filter blocks this recording."
            : "Spotify can't play this recording on your account.";
      setResult(previous => previous?.playable ? previous : { uri, playable: status?.playable, restriction });
    });
    return () => { live = false; };
  }, [host, uri]);
  // Actual playback confirms access even if Spotify's catalogue lookup failed.
  useEffect(() => {
    if (uri && playing) setResult({ uri, playable: true });
  }, [uri, playing]);
  return result?.uri === uri ? result : undefined;
}

function ReviewDetail({ onParticipation, account, host, editor, active, submission, displayed, track, playingIt, availability, draft, lock, onDeciding, opening, onPlay, onOpen,
  onRevision, onSubmissionChanged, onActivity, onReviewed, onDecided, onRefresh, onBack, backLabel, onClose }: {
  account?: string;
  host: Host;
  editor: ReviewEditor;
  active: boolean;
  submission: ReviewSubmission;
  track?: ReviewTrack;
  playingIt: boolean;
  availability?: ReviewAvailability;
  displayed?: ReviewPreview;
  draft?: ReviewDraft;
  lock?: ReviewLockView;
  onDeciding(deciding: boolean): void;
  opening: boolean;
  onPlay(uri: string, preview?: ReviewPreview, positionMs?: number, switchingVersion?: boolean): void;
  onOpen(open: ReviewOpen): void;
  onRevision(submission: ReviewSubmission): void;
  onSubmissionChanged(submission: ReviewSubmission): void;
  onParticipation(id: string): void;
  onActivity(events: [string, number][]): void;
  onReviewed(id: string): void;
  onDecided(message: string, approved: boolean): void;
  onRefresh(): void;
  onBack(): void;
  backLabel: string;
  onClose(): void;
}) {
  const restriction = availability?.restriction;
  const uri = track?.uri;
  const decision = reviewDecisionLabel(submission.status);
  const quality = GRADES.find(([value]) => value === submission.quality_grade)?.[1];
  const decisionDetails = [quality, submission.decided_at && ago(submission.decided_at)].filter(Boolean).join(" · ");
  const changesRequested = submission.status === "changes_requested";
  const [ttml, setTtml] = useState<string | null>();
  const [preview, setPreview] = useState<Lyrics>();
  const editorDraft = draft?.uri === uri && matchesReview(draft?.submission, submission) ? draft : undefined;
  const editorOpen = !!editorDraft?.open;
  const displayedSongDraft = useSyncExternalStore(editor.subscribe, editor.songDraftPreview);
  const savedUri = !editorDraft && ttml ? uri : undefined;
  const snapshot = useSyncExternalStore(
    useCallback(update => savedUri ? watchDraft(savedUri, update) : () => {}, [savedUri]),
    () => savedUri ? draftSnapshot(savedUri) : null,
  );
  const savedDraft = useMemo(() => parseDraft(snapshot), [snapshot]);
  const hasSavedDraft = !!savedDraft?.lines.length && !savedDraft.review?.submitterId && matchesReview(savedDraft.review, submission);
  const { savedReview, resumeRequired, songDraftEdit, editedLines: songDraftLines, songDraftUnmatched } = useMemo(() => {
    if (!uri || !ttml || editorDraft) return {};
    if (hasSavedDraft && savedDraft?.review) {
      const { song, review } = savedDraft;
      if (!preview || song?.uri !== uri) return { resumeRequired: true };
      try {
        const meta = creatorTrackMeta(song);
        const lines = joinHyphenated(fromLyrics(preview, { preserveSpans: true }));
        const edited = resumeReviewLines(lines, savedDraft.lines);
        if (!lines.length || !progress(edited).done) return { resumeRequired: true };
        const metadata = reviewMetadata(meta, preview);
        const entries = withTrackMetadata(metadata, meta);
        const editedEntries = withTrackMetadata(savedDraft.metadata ?? metadata, meta);
        const rewritten = toTtml(edited, meta, editedEntries);
        if (rewritten === toTtml(lines, meta, entries)) return {};
        const savedReview: ReviewDraft = {
          assist: savedDraft.assist,
          uri, lines: edited, ready: true, open: false, submission: { ...review, changed: true },
          save: () => reviewTtmlWithEdits({ ttml, lines, entries }, edited, editedEntries, rewritten),
        };
        return { savedReview };
      } catch {
        return { resumeRequired: true };
      }
    }
    if (!preview || displayedSongDraft?.song.uri !== uri) return {};
    const song = creatorTrackMeta(displayedSongDraft.song);
    const lines = joinHyphenated(fromLyrics(preview, { preserveSpans: true }));
    const editedLines = applySongDraftToReview(lines, displayedSongDraft.lines);
    if (!editedLines) return { songDraftUnmatched: true };
    const entries = withTrackMetadata(reviewMetadata(song, preview), song);
    const draftTtml = toTtml(editedLines, song, entries);
    if (draftTtml === toTtml(lines, song, entries)) return {};
    const songDraftEdit = reviewTtmlWithEdits({ ttml, lines, entries }, editedLines, entries, draftTtml);
    return { songDraftEdit, editedLines };
  }, [uri, ttml, preview, displayedSongDraft, editorDraft, savedDraft, hasSavedDraft]);
  const hasEdits = (!!editorDraft?.ready && editorDraft.submission.changed) || !!savedReview || !!songDraftEdit;
  const hasSongDraft = !!savedDraft?.lines.length && !savedDraft.review;
  const [loadingVersion, setLoadingVersion] = useState<string>();
  const historical = displayed?.historical;
  const [diff, setDiff] = useState<DiffRow[] | null>();
  const [kinds, setKinds] = useState<{ kind: EditKind; lines: number }[]>([]);
  const [comments, setComments] = useState<ReviewComment[]>();
  const [reviewNotes, setReviewNotes] = useState<ReviewTimelineEvent[]>([]);
  const [sentId, setSentId] = useState<string>();
  const { replyKey, decisionKey } = reviewDraftKeys(account, submission);
  const [reply, setReply] = useState(() => readReviewDraftText(replyKey).slice(0, reviewNoteLimit));
  const currentReply = useRef(reply);
  const updateReply = (text: string) => {
    saveReviewDraftText(replyKey, text);
    currentReply.current = text;
    setReply(text);
  };
  const [sending, setSending] = useState(false);
  const [commentError, setCommentError] = useState(false);
  const [decisionDraft, setDecisionDraft] = useState(() => readReviewDecisionDraft(decisionKey));
  const currentDecision = useRef(decisionDraft);
  const { grade, note, outcome, reason } = decisionDraft;
  const updateDecision = useCallback((patch: Partial<ReviewDecisionDraft>) => {
    const next = { ...currentDecision.current, ...patch };
    saveReviewDraftText(decisionKey, JSON.stringify(next));
    currentDecision.current = next;
    setDecisionDraft(next);
  }, [decisionKey]);
  const noteField = useRef<HTMLTextAreaElement>(null);
  const [quoteTooLong, setQuoteTooLong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState<ReturnType<typeof reviewVersions>>([]);
  const [decisionError, setDecisionError] = useState("");
  // another reviewer's lock keeps the decisions shut
  const stale = !!uploads.length && uploads[0].revision_id !== submission.head_revision_id;
  const reviewBlocked = !lock?.free || stale || !!historical || !!loadingVersion;
  const canQuote = submission.status === "pending" && !busy && !reviewBlocked;
  const quotingAllowed = useRef(canQuote);
  quotingAllowed.current = canQuote;
  const id = submission.id;
  useEffect(() => {
    let live = true;
    if (submission.head_revision_id && !submission.instrumental)
      revisionTtml(submission.head_revision_id).then(
        (text) => {
          if (!live) return;
          setTtml(text);
          try { setPreview(parseLocalTtml(text)); }
          catch (error) { host.notifyError(String(error)); }
        },
        (error) => {
          if (!live) return;
          setTtml(null);
          host.notifyError(String(error));
        },
      );
    return () => {
      live = false;
    };
  }, [submission, id, host]);
  useEffect(() => {
    let live = true;
    setCommentError(false);
    const load = async () => {
      const events = await reviewTimeline(id).catch(() => undefined);
      if (!live) return;
      if (events) setUploads(reviewVersions(events));
      if (events) setReviewNotes(events.filter(event => isReviewDecision(event) && event.note?.trim()));
      const list = events ? timelineComments(events) : await reviewComments(id);
      if (!live) return;
      setCommentError(!events);
      setComments(list);
      if (submission.status === "changes_requested") {
        const latest = (events?.map(event => event.at) ?? list.map(comment => comment.created_at))
          .reduce((max, at) => Math.max(max, Date.parse(at) || 0), 0);
        if (latest) onActivity([[id, latest]]);
      }
    };
    void load().catch(() => { if (live) setCommentError(true); });
    return () => { live = false; };
  }, [id, submission, onActivity]);
  useEffect(() => {
    if (!ttml || submission.kind !== "edit" || !submission.base_revision_id)
      return setDiff(null);
    let live = true;
    const lines = (lyrics: Lyrics) =>
      lyrics.lines
        .filter((line) => !line.background)
        .map((line) => ({ text: line.text, startMs: line.start_ms }));
    revisionTtml(submission.base_revision_id)
      .then((base) => [parseLocalTtml(base), parseLocalTtml(ttml)] as const)
      .then(
        ([before, after]) => {
          if (!live) return;
          setDiff(diffLines(lines(before), lines(after)));
          setKinds(editKinds(before, after));
        },
        () => live && setDiff(null),
      );
    return () => {
      live = false;
    };
  }, [ttml, submission]);
  const version = uploads.find(v => v.revision_id === loadingVersion)?.version ??
    (loadingVersion && loadingVersion === submission.base_revision_id ? 0 : undefined);
  useEffect(() => {
    if (!loadingVersion) return;
    if (!uri || restriction || !active || stale || version === undefined || !submission.head_revision_id) {
      setLoadingVersion(undefined);
      return;
    }
    let live = true;
    const revision = submission.head_revision_id;
    void revisionTtml(loadingVersion).then(text => {
      if (!live) return;
      const lyrics = parseLocalTtml(text);
      setLoadingVersion(undefined);
      onPlay(uri, { uri, submission: { id, revision }, exact: true,
        historical: { revision: loadingVersion, version, ttml: text }, lyrics }, undefined, true);
    }).catch(error => {
      if (!live) return;
      setLoadingVersion(undefined);
      host.notifyError(String(error));
    });
    return () => { live = false; };
  }, [active, loadingVersion, version, stale, uri, restriction, submission.head_revision_id, id, host, onPlay]);
  const selectVersion = (next: string) => {
    if (!uri || !preview || !ttml || !submission.head_revision_id) return;
    setLoadingVersion(next || undefined);
    if (!next) onPlay(uri, { uri, submission: { id, revision: submission.head_revision_id },
      lyrics: preview, edit: { submission, uri, ttml }, exact: true }, undefined, true);
  };
  const instrumental = !!submission.instrumental;
  const canDecide = instrumental || !!ttml;
  const playSubmission = (positionMs?: number) => {
    if (!uri) return;
    if (displayed?.exact) return onPlay(uri, displayed, positionMs);
    const revision = submission.head_revision_id;
    const submissionPreview = preview && revision && ttml && (positionMs === undefined || !editorOpen)
      ? { uri, submission: { id, revision }, lyrics: preview, edit: { submission, uri, ttml } }
      : undefined;
    onPlay(uri, submissionPreview, positionMs);
  };
  const seek = uri && !restriction ? playSubmission : undefined;
  const refreshPublished = (published: ReviewSubmission) => {
    const trackId = uri?.split(":").at(-1);
    if (!trackId) return;
    const playing = host.track();
    refreshPublishedLyrics(playing?.id === trackId ? playing : { id: trackId }, undefined, published.head_revision_id
      ? { songId: published.song_id, revision: published.head_revision_id }
      : undefined);
  };
  const restoreBlocked = stale || loadingVersion ? "Wait for the latest version."
    : !lock?.ours || !account ? "Take the review lock to restore lines."
    : editorOpen || hasEdits || hasSavedDraft || opening ? "Finish your Creator draft before restoring lines." : undefined;
  const showRevision = (updated: ReviewSubmission) => {
    const nextKey = reviewDraftKeys(account, updated).decisionKey;
    saveReviewDraftText(nextKey, JSON.stringify(currentDecision.current));
    if (decisionKey !== nextKey) saveReviewDraftText(decisionKey, "");
    onRevision(updated);
  };
  const restore = async (from: string, op: RestoreLine) => {
    if (busy || restoreBlocked || !account || submission.status !== "pending") return;
    setBusy(true);
    try {
      const updated = await restoreReviewLine(submission, from, op, account);
      if (account !== submission.submitter_id) onParticipation(id);
      showRevision(updated);
    } finally { setBusy(false); }
  };
  const decide = async (action: ReviewAction, withEdits = false) => {
    if (busy || reviewBlocked || submission.status !== "pending" || !canDecide) return;
    if (action === "approve" && (withEdits !== hasEdits || (!instrumental && (!track || resumeRequired)))) return;
    setBusy(true);
    onDeciding(true);
    setDecisionError("");
    let saved: ReviewSubmission | undefined;
    try {
      const candidate = withEdits ? editorDraft ?? savedReview : undefined;
      const reviewDraft = candidate?.uri === uri && candidate?.ready && candidate.submission.changed &&
        matchesReview(candidate.submission, submission) ? candidate : undefined;
      const currentSongDraft = withEdits && songDraftEdit && uri && displayedSongDraft &&
        displayedSongDraft === editor.songDraftPreview() && uri === spotifySongUri(host.track()?.id ?? "")
        ? { uri, lines: displayedSongDraft.lines } : undefined;
      const edit = reviewDraft?.save() ?? (currentSongDraft ? songDraftEdit : undefined);
      const approvedDraft = reviewDraft ?? currentSongDraft;
      if (withEdits && !edit) throw new Error("Open this submission in TTML Creator to approve your corrections.");
      const reviewer = account ?? cachedLyssnaProfile()?.id;
      if (!reviewer) throw new Error("Sign in to Lyssna to review this submission.");
      const latest = await reviewSubmission(id, reviewer);
      if (latest.status !== "pending" || latest.head_revision_id !== submission.head_revision_id ||
        !!latest.instrumental !== instrumental) {
        onSubmissionChanged(latest);
        host.notifyError("This submission changed. Open it again from the queue.");
        onRefresh();
        onBack();
        return;
      }
      if (action === "approve" && !instrumental && (
        (savedUri && draftSnapshot(savedUri) !== snapshot) ||
        (editor.draft() !== draft && (editorDraft || matchesReview(editor.draft()?.submission, submission)))
      )) throw new Error("Your review draft changed. Check the latest edits before approving.");
      if (edit && approvedDraft) {
        saved = await submitReviewEdit(id, edit, reviewer, reviewDraft?.format,
          assistHints(reviewDraft ? reviewDraft.assist : displayedSongDraft?.assist, reviewDraft?.lines ?? songDraftLines ?? [], edit));
        const versions = reviewVersions(await reviewTimeline(id));
        if (saved.status !== "pending" || !saved.head_revision_id || versions[0]?.actor_id !== reviewer ||
            versions[0].revision_id !== saved.head_revision_id || versions[1]?.revision_id !== latest.head_revision_id) {
          throw new Error("The version history changed. Review the latest lyrics before approving.");
        }
        if (reviewer !== submission.submitter_id) onParticipation(id);
        dismissSubmittedDraft(approvedDraft.uri, approvedDraft.lines);
      }
      const decided = await decideReview(id, action, {
        grade: action === "approve" && !instrumental ? grade : undefined,
        reason: action === "reject" ? reason : undefined,
        note: note.trim() || undefined,
      }, reviewer);
      saveReviewDraftText(decisionKey, "", JSON.stringify(decisionDraft));
      onReviewed(id);
      onSubmissionChanged(decided);
      if (decided.status === "changes_requested") onActivity([[id, Date.parse(decided.decided_at ?? "") || Date.now()]]);
      if (action === "approve") refreshPublished(decided);
      const expected = saved?.head_revision_id ?? latest.head_revision_id;
      if (expected && decided.head_revision_id && decided.head_revision_id !== expected) {
        host.notifyError("Lyssna recorded the decision on another revision. Check the submission history.");
        onRefresh();
        onBack();
        return;
      }
      onDecided(
        action === "approve"
          ? `Approved ${submission.song_title}${edit ? " with edits" : ""}.`
          : action === "reject"
            ? `Rejected ${submission.song_title}.`
            : `Asked for changes to ${submission.song_title}.`,
        action === "approve",
      );
    } catch (error) {
      onDeciding(false);
      const message = error instanceof Error ? error.message : String(error);
      if (saved) {
        const current = await reviewSubmission(id, account).catch(() => saved!);
        if (current.status === "approved") refreshPublished(current);
        showRevision(current);
        host.notifyError(`Edits saved. Check approval status before retrying. ${message}`);
      } else {
        setDecisionError(message);
        host.notifyError(message);
      }
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    const sent = currentReply.current;
    const body = sent.trim();
    if (!body || sending || (comments === undefined && !commentError)) return;
    setSending(true);
    try {
      const comment = await addReviewComment(id, body);
      if (comment.author_id && comment.author_id !== submission.submitter_id) onParticipation(id);
      setComments((list) => [...(list ?? []), comment]);
      if (submission.status === "changes_requested") onActivity([[id, Date.parse(comment.created_at)]]);
      setSentId(comment.id);
      saveReviewDraftText(replyKey, "", sent);
      if (currentReply.current === sent) {
        currentReply.current = "";
        setReply("");
      }
    } catch (error) {
      host.notifyError(String(error));
    } finally {
      setSending(false);
    }
  };
  const replyEmoji = useEmojiShortcodes(updateReply, () => void send());
  const noteEmoji = useEmojiShortcodes(note => { updateDecision({ note }); setQuoteTooLong(false); });
  const changed = diff?.filter((row) => row.kind !== "same" || row.retimed);

  const appendQuote = useCallback((quote: string, beginComment = false) => {
    const field = noteField.current;
    if (!field || !quotingAllowed.current) return;
    const previous = field.value;
    const separator = previous && !previous.endsWith("\n") ? "\n" : "";
    const next = previous + separator + quote + (beginComment ? "\n" : "");
    const tooLong = next.length > reviewNoteLimit;
    setQuoteTooLong(tooLong);
    if (!tooLong) updateDecision({ note: next });
    window.requestAnimationFrame(() => {
      if (!field.isConnected) return;
      field.focus();
      if (!tooLong) field.setSelectionRange(next.length, next.length);
    });
  }, [updateDecision]);
  const commentOnQuote = useCallback((quote: ReviewQuote) => appendQuote(formatReviewQuote(quote), true), [appendQuote]);
  useLayoutEffect(() => {
    if (active && uri && ttml && canQuote && !instrumental) {
      return editor.registerQuoteContext({ uri, id, revision: submission.head_revision_id, comment: commentOnQuote });
    }
  }, [active, editor, uri, id, submission.head_revision_id, ttml, canQuote, instrumental, commentOnQuote]);
  const quoteDrag = (text: string, startMs?: number) => {
    if (!canQuote || !text.trim()) return {};
    return {
      draggable: true,
      title: "Drag into the decision note to quote",
      onDragStart(event: DragEvent<HTMLLIElement>) {
        event.dataTransfer.setData(reviewQuoteType, formatReviewQuote({ text, startsMs: [startMs] }));
        event.dataTransfer.effectAllowed = "copy";
      },
    };
  };
  const dropQuote = (event: DragEvent<HTMLTextAreaElement>) => {
    delete event.currentTarget.dataset.quoteOver;
    const quote = event.dataTransfer.getData(reviewQuoteType);
    if (!quote) return;
    event.preventDefault();
    event.stopPropagation();
    appendQuote(quote);
  };

  return (
    <div className="review-detail">
      <header className="review-head">
        <button className="review-icon" disabled={busy} onClick={onBack} aria-label={backLabel} title={backLabel}>
          <ArrowLeft size={16} />
        </button>
        <TrackArtwork className="review-cover" src={track?.cover} />
        <h3 title={submission.song_title}>{submission.song_title}</h3>
        <button className="review-icon" onClick={onClose} aria-label="Close review">
          <X size={16} />
        </button>
      </header>
      <p className="review-meta">
        {instrumental ? "Marked instrumental" : submission.kind === "edit" ? "Edit" : "New lyrics"} by{" "}
        <ReviewUsername username={submission.submitter_name} /> · {submitterRole(submission)} ·{" "}
        {ago(submission.submitted_at)}
        {submission.client?.kind === "web" ? " via lyssna.org" :
          submission.client?.kind === "app" && submission.client.name ? ` via ${submission.client.name}` : ""}
        {uri && track?.isrc && <><br />Matched on Spotify by ISRC {track.isrc}</>}
      </p>
      {lock && <ReviewLockBar view={lock} />}
      {submission.status === "pending" && availability && availability.playable === undefined &&
        <FeedbackNotice>Spotify couldn't confirm availability. Play the song to claim this review.</FeedbackNotice>}
      {submission.status === "pending" && track && !uri &&
        <FeedbackNotice>{track.isrc
          ? `Couldn't verify a Spotify match for ISRC ${track.isrc}. You haven't claimed this review.`
          : "This submission has no Spotify link. It hasn't been claimed."}</FeedbackNotice>}
      {restriction && <FeedbackNotice tone="warning">{restriction}</FeedbackNotice>}
      <div className="review-buttons">
        <button
          disabled={!uri || !!restriction || opening || busy || (!instrumental && !!submission.head_revision_id && ttml === undefined)}
          title={restriction ?? (track && !uri ? "No Spotify link for this song" : undefined)}
          onClick={() => playSubmission()}
        >
          <Play size={14} /> {playingIt ? "Playing" : "Play song"}
        </button>
        {!instrumental && <button
          disabled={!uri || !ttml || editorOpen || opening || busy || !!historical || !!loadingVersion}
          onClick={() => uri && ttml && onOpen({ submission, uri, ttml, resumeDraft: true })}
        >
          <SquarePen size={14} />{" "}
          {opening ? "Opening…" : editorOpen ? "Opened in editor" : hasSavedDraft ? "Resume saved draft" : "Open in editor"}
        </button>}
        {hasSongDraft && !songDraftEdit && !instrumental && <button
          disabled={!uri || !ttml || opening || busy || !!historical || !!loadingVersion}
          title="Apply matching lyric, section and vocal edits using the submitted timing"
          onClick={() => uri && ttml && onOpen({ submission, uri, ttml, useSongDraft: true })}
        >
          <SquarePen size={14} /> Use saved song draft
        </button>}
        <div className="review-version-actions">
          <a href={`https://lyssna.org/submission?id=${encodeURIComponent(id)}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} /> Open on site
          </a>
          {!instrumental && !stale && !!uploads.length && <Dropdown aria-label="Submission version"
            disabled={!uri || !!restriction || !ttml || !preview || busy || opening} aria-busy={!!loadingVersion}
            value={loadingVersion ?? historical?.revision ?? ""} onChange={selectVersion}>
            {uploads.map(event => {
              const current = event.revision_id === submission.head_revision_id;
              return <option key={event.revision_id} value={current ? "" : event.revision_id}
                title={`${event.actor_name || "Deleted user"} - ${new Date(event.at).toLocaleString()}${event.restored_version != null ? " - restored from v" + event.restored_version : ""}`}>
                v{event.version}{current ? " (current)" : ""}
              </option>;
            })}
            {submission.base_revision_id && <option value={submission.base_revision_id}>v0 (original)</option>}
          </Dropdown>}
        </div>
      </div>
      {instrumental && <p className="review-instrumental">
        This submission marks the song as instrumental. Listen to confirm before approving.
      </p>}
      {changesRequested && <span className="review-decision-label" data-decision={submission.status}
        title={decisionDetails || undefined}>{decision}</span>}
      {stale && <p role="alert">A newer version is available. Reopen this submission before reviewing.</p>}
      {loadingVersion && <p className="review-meta" role="status">Loading version {version}...</p>}
      {historical && !loadingVersion && ttml && submission.status === "pending" && <>
        <p className="review-meta">Select the current version to edit or decide this submission.</p>
        <RestoreLines key={historical.revision} source={historical.revision} previous={historical.ttml}
          ttml={ttml} busy={busy} blocked={restoreBlocked} restore={restore} />
      </>}
      {submission.kind === "edit" && !instrumental && (
        <section className="review-section">
          <h4>Changes</h4>
          {!!kinds.length && (
            <ul className="review-kinds">
              {kinds.map(({ kind, lines }) => (
                <li key={kind}>
                  {kind}{" "}
                  <span>
                    {lines} {lines === 1 ? "line" : "lines"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {diff === undefined ? (
            <p className="review-empty">Comparing…</p>
          ) : diff === null ? (
            <p className="review-empty">
              Couldn't compare with the live lyrics.
            </p>
          ) : !changed?.length ? (
            !kinds.length && (
              <p className="review-empty">
                No line changes; only song details differ.
              </p>
            )
          ) : (
            <ol className="review-diff">
              {diff.map((row, index) =>
                row.kind === "same" && !row.retimed ? null : (
                  <li
                    key={index}
                    data-kind={row.kind === "same" ? "retimed" : row.kind}
                    {...quoteDrag(row.text)}
                  >
                    {row.text || "(empty line)"}
                  </li>
                ),
              )}
            </ol>
          )}
        </section>
      )}
      <section className="review-section">
        <h4>Summary</h4>
        <ReviewThread comments={comments} notes={reviewNotes} uploads={uploads} submission={submission} failed={commentError}
          sentId={sentId} seek={seek} />
        <div className="review-reply">
          <input
            value={reply}
            placeholder="Add a comment"
            aria-label="Comment"
            maxLength={reviewNoteLimit}
            {...replyEmoji.props}
          />
          {replyEmoji.menu}
          <button onClick={() => void send()} disabled={!reply.trim() || sending || (comments === undefined && !commentError)}>
            Send
          </button>
        </div>
      </section>
      {changesRequested ? null : submission.status !== "pending" ? (
        decision ? (
          <section className="review-section">
            <h4>{decision}</h4>
            {decisionDetails && <p className="review-meta">{decisionDetails}</p>}
          </section>
        ) : <p className="review-empty">This submission is no longer waiting for review.</p>
      ) : <section className="review-section review-decide" data-outcome={outcome}>
        <h4>Decision</h4>
        {decisionError && <p className="review-empty" role="alert">{decisionError}</p>}
        <div
          className="review-outcomes"
          role="radiogroup"
          aria-label="Decision"
        >
          {(
            [
              ["approve", "Approve", CircleCheck],
              ["request-changes", "Changes", MessageSquareWarning],
              ["reject", "Reject", CircleX],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              role="radio"
              aria-checked={outcome === value}
              data-outcome={value}
              disabled={busy}
              onClick={() => updateDecision({ outcome: value })}
            >
              <Icon size={15} /> {label}
            </button>
          ))}
        </div>
        {outcome === "approve" && !instrumental && (
          <>
            <small className="review-label">Quality</small>
            <div
              className="review-choice"
              role="radiogroup"
              aria-label="Quality"
            >
              {GRADES.map(([value, label]) => (
                <button
                  key={value}
                  role="radio"
                  aria-checked={grade === value}
                  className={grade === value ? "active" : ""}
                  disabled={busy}
                  onClick={() => updateDecision({ grade: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        {outcome === "reject" && (
          <>
            <small className="review-label">Reason</small>
            <div
              className="review-choice"
              role="radiogroup"
              aria-label="Reject reason"
            >
              {REJECT_REASONS.map(([value, label]) => (
                <button
                  key={value}
                  role="radio"
                  aria-checked={reason === value}
                  className={reason === value ? "active" : ""}
                  disabled={busy}
                  onClick={() => updateDecision({ reason: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        <textarea
          ref={noteField}
          value={note}
          placeholder={
            outcome === "request-changes"
              ? "What should the submitter change?"
              : "Note for the submitter (optional)"
          }
          aria-label="Decision note"
          maxLength={reviewNoteLimit}
          disabled={busy}
          {...noteEmoji.props}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes(reviewQuoteType)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            event.currentTarget.dataset.quoteOver = "";
          }}
          onDragLeave={(event) => { delete event.currentTarget.dataset.quoteOver; }}
          onDrop={dropQuote}
        />
        {noteEmoji.menu}
        {quoteTooLong && <p className="review-empty" role="alert">This quote would exceed the 2,000-character note limit.</p>}
        <div className="review-buttons">
          {outcome === "approve" ? (
            <>
              <button
                className="review-confirm"
                disabled={busy || reviewBlocked || !canDecide || hasEdits || (!instrumental && (!track || resumeRequired))}
                title={hasEdits ? "Use Approve with edits to include your corrections"
                  : resumeRequired ? "Resume your saved draft to check the edits before approving." : undefined}
                onClick={() => void decide("approve")}
              >
                <CircleCheck size={14} /> {instrumental ? "Approve as instrumental" : "Approve"}
              </button>
              {!instrumental && <button
                className="review-confirm"
                disabled={busy || reviewBlocked || !ttml || !hasEdits}
                title={
                  songDraftEdit
                    ? "Apply the draft's lyric, section and vocal edits using the submitted timing"
                    : songDraftUnmatched
                      ? "The draft's lyrics couldn't be matched to the submitted timing. Open the submission in Creator."
                      : hasEdits
                        ? "Save your corrections on this submission with credit to you, then approve it"
                        : hasSavedDraft ? "Resume your review draft first"
                          : hasSongDraft ? "Use the saved song draft to attach it to this review"
                            : "Make corrections to the submitted lyrics in TTML Creator first"
                }
                onClick={() => void decide("approve", true)}
              >
                <SquarePen size={14} /> Approve with edits
              </button>}
            </>
          ) : outcome === "request-changes" ? (
            <button
              className="review-confirm"
              disabled={busy || reviewBlocked || !canDecide || !note.trim()}
              title={
                note.trim() ? undefined : "Write a note saying what to change"
              }
              onClick={() => void decide("request-changes")}
            >
              <MessageSquareWarning size={14} /> Ask for changes
            </button>
          ) : (
            <button
              className="review-confirm"
              disabled={busy || reviewBlocked || !canDecide}
              onClick={() => void decide("reject")}
            >
              <CircleX size={14} /> Reject
            </button>
          )}
        </div>
      </section>}
    </div>
  );
}
