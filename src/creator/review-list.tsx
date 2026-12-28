import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Ellipsis, Eye, EyeOff, MessageCircle } from "lucide-react";
import { popoverClosed } from "../anchored-popover";
import { useCommittedRef } from "../component-refs";
import { focusFirstButton } from "../focus";
import type { Host } from "../host";
import { stopPropagation } from "../listen";
import { cachedLyssnaProfile } from "../lyssna-account";
import { ReviewSkeleton } from "../review-skeleton";
import { TrackArtwork } from "../spotify-artwork";
import { reviewSubmission, type ReviewLock, type ReviewSubmission } from "./review-api";
import { isSelfApprovedSubmission, reviewDecisionLabel } from "./review-timeline";
import type { useReviewHistory } from "./review-history";
import { ignoredReviews, ignoreReasons } from "./review-ignore";
import { ago, HolderFace, reviewTime, reviewTimes, ReviewUsername, submitterRole } from "./review-labels";
import { newestFirst } from "./feedback-history";
import { useReviewTrack } from "./use-review-track";

const historyEntryMaxAge = 5 * 60_000;
const historyRequestInterval = 650;
const skeletonRowHeight = 76;
const historySkeletonRows = 8;

const activityTime = (submission: ReviewSubmission, activity: Map<string, number>) =>
  submission.status === "changes_requested"
    ? Math.max(reviewTimes(submission).activity, activity.get(submission.id) ?? 0)
    : 0;

export function ReviewList({ host, active, onPick, historyCache, queueItems, locks, activity, replies, ignored }: {
  ignored: ReturnType<typeof ignoredReviews.all>;
  replies?: ReadonlySet<string>;
  host: Host;
  active: boolean;
  onPick: (submission: ReviewSubmission) => void;
  historyCache: ReturnType<typeof useReviewHistory>;
  queueItems?: ReviewSubmission[];
  locks?: Record<string, ReviewLock> | null;
  activity?: ReadonlyMap<string, boolean>;
}) {
  const [opening, setOpening] = useState<string>();
  const [openError, setOpenError] = useState<string>();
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
  const unignored = useMemo(() => ignored.size ? queueItems?.filter(item => !ignored.has(item.id)) : queueItems,
    [queueItems, ignored]);
  const hidden = queueItems && unignored ? queueItems.length - unignored.length : 0;
  const historyItems = history ? historyCache.page?.items : undefined;
  const visibleHistory = useMemo(() => {
    if (!historyItems) return;
    const filtered = historyItems.filter(item => {
      if (ignoreInstrumentals && item.instrumental) return false;
      return !ignoreSelfApproved || !isSelfApprovedSubmission(item);
    });
    return newestFirst(filtered, item => Math.max(reviewTime(item), activityTime(item, historyCache.activity)));
  }, [historyItems, ignoreInstrumentals, ignoreSelfApproved, historyCache.activity]);
  const visible = history ? visibleHistory : showIgnored ? queueItems : unignored;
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
    focusFirstButton(element);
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
  const actions = useCommittedRef({
    pick,
    toggle(item: ReviewSubmission, button: HTMLButtonElement) {
      if (options?.item.id === item.id) menu.current?.hidePopover();
      else setOptions({ item, button });
    },
  });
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
            {visible.map(item => (
              <ReviewSongRow key={item.id} host={host} submission={item} actions={actions}
                ignored={history ? undefined : ignored.get(item.id)} showDecision={history}
                busy={opening === item.id} disabled={!!opening} expanded={options?.item.id === item.id}
                unreadReply={replies?.has(item.id)} interacted={activity?.has(item.id)}
                activity={history ? activityTime(item, historyCache.activity) : 0}
                lock={locks ? locks[item.id] : item.review_lock} />
            ))}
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
            if (popoverClosed(event)) setOptions(undefined);
          }}
          onKeyDown={event => {
            if (event.key !== "Escape") return;
            stopPropagation(event);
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

function ReviewSongRow({
  host, submission, actions, ignored, showDecision, busy, disabled, expanded, interacted, unreadReply, activity, lock,
}: {
  host: Host;
  submission: ReviewSubmission;
  actions: RefObject<{
    pick: (item: ReviewSubmission) => void;
    toggle: (item: ReviewSubmission, button: HTMLButtonElement) => void;
  }>;
  ignored?: string;
  showDecision: boolean;
  busy: boolean;
  disabled: boolean;
  expanded: boolean;
  interacted?: boolean;
  unreadReply?: boolean;
  activity: number;
  lock?: ReviewLock;
}) {
  const row = useRef<HTMLSpanElement>(null);
  const track = useReviewTrack(host, submission, row);
  const decision = showDecision ? reviewDecisionLabel(submission.status) : undefined;
  // Keep relative times and lock ownership current even when the list
  // rerenders with the same submissions.
  const times = reviewTimes(submission);
  const submitted = ago(times.submitted);
  const decided = decision && (activity > times.reviewed ? ` · Active ${ago(activity)}` :
    submission.decided_at && ` · ${ago(times.reviewed)}`);
  const mine = !showDecision && lock && lock.user.id === cachedLyssnaProfile()?.id;
  const details = useMemo(() => (
    <>
      {showDecision && !track ? <span className="review-cover review-cover-pending" aria-hidden="true" />
        : <TrackArtwork className="review-cover" src={track?.cover} />}
      <span className="review-song" ref={row}>
        <strong title={submission.song_title}>{submission.song_title}</strong>
        {track?.artists && <span>{track.artists}</span>}
        <small className="review-byline">
          {submission.instrumental ? "Instrumental" : submission.kind === "edit" ? "Edit" : "New"} · <ReviewUsername username={submission.submitter_name} /> ·{" "}
          <span>{submitterRole(submission)} · {submitted}</span>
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
          {decision}{decided}
        </small>}
        {!showDecision && lock && (
          <small className="review-holder"><HolderFace holder={lock.user} />
            {mine ? "You're reviewing" : <>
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
  ), [showDecision, track, submission, submitted, unreadReply, decision, decided, lock, mine, ignored, interacted]);
  return useMemo(() => (
    <li className={ignored ? "review-ignored" : undefined}>
      <div className="review-pick" aria-busy={busy}>
        <button className="review-open" aria-label={`Review ${submission.song_title}`} disabled={disabled}
          onClick={() => void actions.current.pick(submission)} />
        {details}
      </div>
      {!showDecision && <button type="button" className="review-more" disabled={disabled}
        title="Submission options" aria-label={`Options for ${submission.song_title}`}
        aria-expanded={expanded} onClick={event => actions.current.toggle(submission, event.currentTarget)}>
        <Ellipsis size={16} />
      </button>}
    </li>
  ), [actions, busy, details, disabled, expanded, ignored, showDecision, submission]);
}
