import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Disc3, ExternalLink, FilePenLine, ListMusic, MessageSquare, Music2, Play, RefreshCw, UserRound, X } from "lucide-react";
import type { Host } from "./host";
import { PublicReviewQueue, SyncQueue } from "./sync-queue";
import { useEmojiShortcodes } from "./creator/emoji-shortcodes";
import { cachedLyssnaProfile, hasLyssnaSession, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { readActAs, subscribeActAs, type ActAs } from "./lyssna-act-as";
import { lyssnaProfileUrl, SongSheetContext, SongSheetScope } from "./song-sheet";
import { TrackArtwork } from "./spotify-artwork";
import { readSidebarDetail, saveSidebarDetail } from "./sidebar-location";
import type { LyssnaNotification, LyssnaNotifications } from "./lyssna-notifications";
import { reviewDecisionLabel, reviewTrackInfo, revisionTtml, type ReviewComment, type ReviewSubmission, type ReviewTrack, type ReviewTrackSource } from "./creator/review-api";
import type { ReviewOpen } from "./creator/review-editor";
import { TimestampText } from "./creator/review-timestamps";
import { useReviewTrack } from "./creator/use-review-track";
import {
  canReviseSubmission, isReviewerNotification, listSyncFeedback, mergeFeedbackNotifications, notificationFeedbackSection, notificationLabel,
  readFeedbackReviewer, readSyncFeedback, replyToSyncFeedback,
  syncFeedbackChanged, type FeedbackReviewer, type SyncFeedbackItem, type SyncFeedbackList,
} from "./creator/submission-feedback";
import { newsDate, WhatsNewReleases } from "./whats-new-releases";
import type { SpotifyReleaseBadge } from "./whats-new-topbar";

const feedbackSections = [
  ["to_review", "To review"],
  ["changes_requested", "Changes requested"],
  ["other", "Other feedback"],
  ["approved", "Approved"],
] as const;

function FeedbackText({ body, seek }: { body: string; seek?: (ms: number) => void }) {
  return <p className="whats-new-feedback-text"><TimestampText body={body} seek={seek} /></p>;
}

function ReviewerNote({ body, reviewerId, knownReviewer, seek }: {
  body: string; reviewerId?: string; knownReviewer?: FeedbackReviewer; seek?: (ms: number) => void;
}) {
  const open = useContext(SongSheetContext);
  const [profile, setProfile] = useState<FeedbackReviewer>();
  useEffect(() => {
    if (knownReviewer || !reviewerId) return;
    const request = new AbortController();
    void readFeedbackReviewer(reviewerId, request.signal).then(result => {
      if (!request.signal.aborted) setProfile(result);
    }).catch(() => {});
    return () => request.abort();
  }, [knownReviewer, reviewerId]);

  const reviewer = knownReviewer ?? profile;
  const url = reviewer && lyssnaProfileUrl(reviewer.username);
  return <div>
    <div className="whats-new-reviewer-heading">
      <h4>Reviewer note</h4>
      {reviewer && url && <a className="whats-new-reviewer-profile" href={url} target="_blank" rel="noopener noreferrer"
        aria-haspopup={open ? "dialog" : undefined} onClick={event => {
          if (!open || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          open(url);
        }}>
        <span className="whats-new-reviewer-avatar" aria-hidden="true">
          <UserRound size={14} />
          {reviewer.avatar && <img src={reviewer.avatar} alt="" referrerPolicy="no-referrer"
            onError={event => { event.currentTarget.hidden = true; }} />}
        </span>
        <span>{reviewer.username}</span>
      </a>}
    </div>
    <FeedbackText body={body} seek={seek} />
  </div>;
}

type FeedbackDetail = Awaited<ReturnType<typeof readSyncFeedback>>;

function FeedbackReply({ submission, onSent }: { submission: ReviewSubmission; onSent(comment: ReviewComment): void }) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);
  const text = draft.trim();
  const tooLong = new TextEncoder().encode(text).length > 4000;
  const emoji = useEmojiShortcodes(value => { setDraft(value); setError(undefined); });

  async function send() {
    if (!text || tooLong || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(undefined);
    try {
      const comment = await replyToSyncFeedback(submission, text);
      onSent(comment);
      setDraft("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t send your reply.");
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return <div className="whats-new-feedback-reply">
    <form className="review-reply" onSubmit={event => { event.preventDefault(); void send(); }}>
      <textarea aria-label="Reply to the reviewer" placeholder="Reply to the reviewer…" maxLength={4000} rows={2}
        value={draft} readOnly={sending} {...emoji.props} />
      {emoji.menu}
      <button type="submit" disabled={sending || !text || tooLong}>{sending ? "Sending…" : "Send reply"}</button>
    </form>
    {(error || tooLong) && <p className="review-notice" role="alert">{error ?? "This reply is too long. Shorten it and try again."}</p>}
  </div>;
}

function FeedbackCover({ host, submission, submissionId, songId }: {
  host: Host; submission?: ReviewTrackSource; submissionId?: string; songId?: string;
}) {
  const target = useRef<HTMLDivElement>(null);
  const source = useMemo(() => submission ?? (submissionId || songId ? { id: submissionId, song_id: songId } : undefined),
    [submission, submissionId, songId]);
  const track = useReviewTrack(host, source, target);
  return <div ref={target} aria-hidden="true">
    {source && !track ? <span className="review-cover review-cover-pending" />
      : <TrackArtwork src={track?.cover} className="review-cover" loading="lazy" />}
  </div>;
}

function SyncFeedback({ host, active, actingAs, notifications, entries, hasOlder, onEdit, onReview, onPlay, resetScroll }: {
  host: Host; active: boolean; actingAs?: ActAs; notifications: LyssnaNotifications; entries: readonly LyssnaNotification[];
  hasOlder: boolean;
  onReview(id: string, signal: AbortSignal): Promise<void>;
  onEdit(open: ReviewOpen): void; onPlay(uri: string, ms?: number): Promise<void>; resetScroll(): void;
}) {
  const [signedIn, setSignedIn] = useState(hasLyssnaSession);
  const [accountGeneration, setAccountGeneration] = useState(0);
  const [list, setList] = useState<SyncFeedbackList>();
  const [listError, setListError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [detailId, setDetailId] = useState<string>();
  const [detail, setDetail] = useState<FeedbackDetail>();
  const [track, setTrack] = useState<ReviewTrack>();
  const [detailError, setDetailError] = useState<string>();
  const [opening, setOpening] = useState(false);
  const [openingReview, setOpeningReview] = useState<string>();
  const [acknowledging, setAcknowledging] = useState(false);
  const [notificationError, setNotificationError] = useState<string>();
  const listRequest = useRef(0);
  const detailRequest = useRef(0);
  const restoreDetail = useRef(true);
  const editRequest = useRef(0);
  const reviewRequest = useRef<AbortController>(undefined);
  const lastLoaded = useRef(0);
  const account = useRef(cachedLyssnaProfile()?.id);
  const ttml = useRef<{ id: string; text: Promise<string> } | undefined>(undefined);
  useLayoutEffect(() => () => {
    listRequest.current++;
    detailRequest.current++;
    editRequest.current++;
  }, []);
  const refresh = useCallback(async (force = false) => {
    const request = ++listRequest.current;
    setLoading(true);
    setLoadingOlder(false);
    setListError(undefined);
    setNotificationError(undefined);
    try {
      await readLyssnaProfile();
      if (request !== listRequest.current) return;
      account.current = cachedLyssnaProfile()?.id;
      const [next] = await Promise.all([
        listSyncFeedback(actingAs),
        notifications.refresh(force).catch((error: unknown) => {
          if (request === listRequest.current) setNotificationError(error instanceof Error ? error.message : "Couldn’t load notifications.");
        }),
      ]);
      if (request !== listRequest.current) return;
      lastLoaded.current = Date.now();
      setList(next);
    } catch (error) {
      if (request === listRequest.current) setListError(error instanceof Error ? error.message : "Couldn’t load sync feedback.");
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, [actingAs, notifications]);

  const openDetail = useCallback(async (id: string) => {
    restoreDetail.current = false;
    const request = ++detailRequest.current;
    editRequest.current++;
    setOpening(false);
    setDetailId(id);
    setDetail(undefined);
    setTrack(undefined);
    setDetailError(undefined);
    resetScroll();
    try {
      const next = await readSyncFeedback(id, actingAs);
      if (request !== detailRequest.current) return;
      account.current = cachedLyssnaProfile()?.id;
      saveSidebarDetail("sync-feedback", account.current, { id }, actingAs?.id);
      setDetail(next);
      const info = await reviewTrackInfo(next.submission, host);
      if (request === detailRequest.current) setTrack(info);
    } catch (error) {
      if (request === detailRequest.current) setDetailError(error instanceof Error ? error.message : "Couldn’t open this submission.");
    }
  }, [host, resetScroll, actingAs]);

  useEffect(() => subscribeLyssnaAccount(() => {
    const next = cachedLyssnaProfile()?.id;
    setSignedIn(hasLyssnaSession());
    if (next && next === account.current) return;
    account.current = next;
    setAccountGeneration(value => value + 1);
    restoreDetail.current = true;
    lastLoaded.current = 0;
    listRequest.current++;
    detailRequest.current++;
    editRequest.current++;
    ttml.current = undefined;
    setList(undefined);
    setLoading(false);
    setLoadingOlder(false);
    setListError(undefined);
    setDetailId(undefined);
    setDetail(undefined);
    setTrack(undefined);
    setDetailError(undefined);
    setOpening(false);
    setNotificationError(undefined);
    setAcknowledging(false);
  }), []);

  useEffect(() => {
    if (signedIn && active && (Date.now() - lastLoaded.current >= 30_000)) void refresh();
  }, [signedIn, active, refresh, accountGeneration]);
  useEffect(() => {
    if (!active || !signedIn || !restoreDetail.current) return;
    let live = true;
    void readLyssnaProfile().then(profile => {
      if (!live || !profile?.id || !restoreDetail.current) return;
      restoreDetail.current = false;
      const location = readSidebarDetail("sync-feedback", profile.id, actingAs?.id);
      if (location) void openDetail(location.id);
    }).catch(() => {});
    return () => { live = false; };
  }, [active, signedIn, accountGeneration, actingAs?.id, openDetail]);
  useEffect(() => () => reviewRequest.current?.abort(), [active, accountGeneration, detailId]);

  useEffect(() => {
    if (!signedIn) return;
    const changed = () => {
      lastLoaded.current = 0;
      if (active) void refresh();
      if (detailId) void openDetail(detailId);
    };
    window.addEventListener(syncFeedbackChanged, changed);
    return () => window.removeEventListener(syncFeedbackChanged, changed);
  }, [active, detailId, openDetail, refresh, signedIn]);

  const back = () => {
    saveSidebarDetail("sync-feedback", account.current, undefined, actingAs?.id);
    detailRequest.current++;
    editRequest.current++;
    setDetailId(undefined);
    setOpening(false);
    resetScroll();
  };

  const submitter = detail?.submission;
  const editable = !!submitter && canReviseSubmission(submitter);
  const edit = async (positionMs?: number) => {
    if (!submitter || !track?.uri || !editable || !submitter.head_revision_id) return;
    const id = ++editRequest.current;
    const revision = submitter.head_revision_id;
    setOpening(true);
    setDetailError(undefined);
    try {
      if (ttml.current?.id !== revision) ttml.current = { id: revision, text: revisionTtml(revision) };
      const text = await ttml.current.text;
      if (id !== editRequest.current || readActAs()?.id !== actingAs?.id) return;
      onEdit({ submission: submitter, submitterId: submitter.submitter_id, uri: track.uri, ttml: text, resumeDraft: true, positionMs });
    } catch (error) {
      if (ttml.current?.id === revision) ttml.current = undefined;
      if (id === editRequest.current) setDetailError(error instanceof Error ? error.message : "Couldn’t open these lyrics in the editor.");
    } finally {
      if (id === editRequest.current) setOpening(false);
    }
  };

  const uri = track?.uri;
  const play = uri ? (ms?: number) => {
    const request = detailRequest.current;
    setDetailError(undefined);
    void onPlay(uri, ms).catch((error: unknown) => {
      if (request === detailRequest.current) setDetailError(error instanceof Error ? error.message : "Couldn’t play this song.");
    });
  } : undefined;
  const seekFeedback = editable && uri && submitter.head_revision_id ? (ms: number) => void edit(ms) : play;

  function canMarkNotificationRead(entry: LyssnaNotification) {
    if (isReviewerNotification(entry)) return false;
    const id = entry.payload?.submission_id;
    const submission = submitter && submitter.id === id ? submitter : id ? list?.owned.get(id) : undefined;
    return entry.kind !== "submission.changes_requested" && submission?.status !== "changes_requested";
  }

  const unread = entries.filter(entry => !entry.read);
  const detailUnread = detailId ? unread.filter(entry =>
    entry.payload?.submission_id === detailId && canMarkNotificationRead(entry)).map(entry => entry.id) : [];
  const unreadSubmissions = new Set(unread.filter(entry => !isReviewerNotification(entry)).map(entry => entry.payload?.submission_id));
  const items = list ? mergeFeedbackNotifications(list, entries).filter(item => !unreadSubmissions.has(item.id)) : [];
  const isApproval = (entry: LyssnaNotification) => entry.kind === "submission.approved" && canMarkNotificationRead(entry) &&
    notificationFeedbackSection(entry, list) === "approved";
  const canMarkApprovals = hasOlder || unread.some(isApproval);

  async function markRead(action: () => Promise<void>) {
    if (actingAs) {
      host.notifyError("Notifications are read-only while using Act as.");
      return;
    }
    if (acknowledging) return;
    const accountId = account.current;
    setAcknowledging(true);
    setNotificationError(undefined);
    try { await action(); }
    catch (error) {
      if (account.current === accountId) setNotificationError(error instanceof Error ? error.message : "Couldn’t mark notifications as read.");
    } finally { if (account.current === accountId) setAcknowledging(false); }
  }

  async function loadOlder() {
    if (loadingOlder) return;
    const request = listRequest.current;
    setLoadingOlder(true);
    setNotificationError(undefined);
    try { await notifications.loadOlder(); }
    catch (error) {
      if (request === listRequest.current) setNotificationError(error instanceof Error ? error.message : "Couldn’t load older notifications.");
    } finally {
      if (request === listRequest.current) setLoadingOlder(false);
    }
  }

  async function openReview(id: string) {
    if (reviewRequest.current) return;
    const request = new AbortController();
    reviewRequest.current = request;
    setOpeningReview(id);
    setNotificationError(undefined);
    try { await onReview(id, request.signal); }
    catch (error) {
      if (!request.signal.aborted) setNotificationError(error instanceof Error ? error.message : "Couldn’t open this review.");
    } finally {
      reviewRequest.current = undefined;
      setOpeningReview(undefined);
    }
  }

  const feedbackRow = (item: SyncFeedbackItem) => {
    const date = newsDate(item.date);
    return <li key={item.id}>
      <button type="button" className="whats-new-feedback-row" onClick={() => void openDetail(item.id)}>
        <FeedbackCover host={host} submission={list?.owned.get(item.id)} submissionId={item.id} songId={item.songId} />
        <span className="review-song"><strong>{item.title}</strong><small>{item.label}{date && ` · ${date}`}</small></span>
      </button>
    </li>;
  };

  const notificationRow = (entry: LyssnaNotification) => {
    const label = notificationLabel(entry);
    const { submission_id: submissionId, song_id: songId, song, name } = entry.payload ?? {};
    const forReviewer = isReviewerNotification(entry);
    const tierChanged = entry.kind === "tier.changed";
    const title = tierChanged ? label : song || name || label;
    const description = tierChanged && name ? `New tier: ${name}` : title !== label ? label : undefined;
    const date = newsDate(entry.created_at);
    const content = <>
      {(submissionId || songId) && <FeedbackCover host={host} submission={submissionId ? list?.owned.get(submissionId) : undefined}
        submissionId={submissionId} songId={songId} />}
      <span className="review-song"><strong>{title}</strong><small>{[description, date].filter(Boolean).join(" · ")}</small></span>
    </>;
    const site = submissionId ? `https://lyssna.org/submission?id=${encodeURIComponent(submissionId)}`
      : songId ? `https://lyssna.org/song/${encodeURIComponent(songId)}` : undefined;
    return <li key={entry.id} className="whats-new-notification-row">
      {submissionId
        ? <button type="button" className="whats-new-notification-title" disabled={forReviewer && !!openingReview}
          aria-busy={forReviewer && openingReview === submissionId}
          onClick={() => void (forReviewer ? openReview(submissionId) : openDetail(submissionId))}>{content}</button>
        : site ? <a className="whats-new-notification-title" href={site} target="_blank" rel="noopener noreferrer">{content}</a>
          : <div className="whats-new-notification-title">{content}</div>}
      {canMarkNotificationRead(entry) && <button type="button" disabled={acknowledging}
        onClick={() => void markRead(() => notifications.acknowledge([entry.id]))}
        aria-label={`Mark ${title} as read`}>Mark as read</button>}
    </li>;
  };

  return <div className="whats-new-pane" hidden={!active}>
    {signedIn && actingAs && <p className="review-empty" role="status">Acting as {actingAs.username} · Read-only notifications</p>}
    {!signedIn ? <p className="review-empty">Sign in to Lyssna in Settings to see feedback on your syncs.</p> : detailId ? <>
      <div className="whats-new-controls">
        <button type="button" onClick={back}><ArrowLeft size={15} /> All feedback</button>
        <button type="button" className="review-icon" aria-label="Refresh submission" title="Refresh submission"
          onClick={() => void openDetail(detailId)}><RefreshCw size={15} /></button>
      </div>
      {!detail && !detailError && <p className="review-empty" role="status">Loading submission…</p>}
      {detail && submitter && <>
        <div className="whats-new-feedback-song">
          <TrackArtwork src={track?.cover} className="review-cover" />
          <div className="review-song"><strong>{submitter.song_title}</strong>
            {track?.artists && <span>{track.artists}</span>}
            <small>{reviewDecisionLabel(submitter.status) ?? (submitter.status === "pending" ? "Waiting for review" : submitter.status)}</small></div>
        </div>
        <div className="review-buttons">
          {play && <button type="button" onClick={() => play()}><Play size={15} /> Play song</button>}
          {editable && track?.uri && <button type="button" disabled={opening} onClick={() => void edit()}><FilePenLine size={15} /> Open in editor</button>}
          <a href={`https://lyssna.org/submission?id=${encodeURIComponent(detailId)}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Open on site</a>
          {!!detailUnread.length && <button type="button" disabled={acknowledging}
            onClick={() => void markRead(() => notifications.acknowledge(detailUnread))}>Mark as read</button>}
        </div>
        <section className="whats-new-feedback-notes" aria-label="Reviewer feedback">
          {active && submitter.decision_note?.trim() && <SongSheetScope key={detail.reviewerId} container={document.body}>
            <ReviewerNote body={submitter.decision_note} reviewerId={detail.reviewerId} knownReviewer={detail.reviewer} seek={seekFeedback} />
          </SongSheetScope>}
          {detail.comments.map(comment => <article key={comment.id}>
            <h4>{comment.author_name ?? "Lyssna user"} <small>{newsDate(comment.created_at)}</small></h4>
            <FeedbackText body={comment.body} seek={seekFeedback} />
          </article>)}
          {!submitter.decision_note?.trim() && !detail.comments.length && <p className="review-empty">No comments on this submission yet.</p>}
          {!actingAs && <FeedbackReply key={submitter.id} submission={submitter} onSent={comment => {
            setDetail(previous => previous?.submission.id === submitter.id && !previous.comments.some(item => item.id === comment.id)
              ? { ...previous, comments: [...previous.comments, comment] } : previous);
          }} />}
        </section>
      </>}
      {detailError && <p className="review-notice" role="alert">{detailError}</p>}
    </> : <>
      <div className="whats-new-controls"><h4>Submission feedback</h4>
        <button type="button" className="review-icon" aria-label="Refresh feedback" title="Refresh feedback" disabled={loading || loadingOlder || acknowledging}
          onClick={() => void refresh(true)}><RefreshCw size={15} /></button>
      </div>
      {feedbackSections.map(([section, label]) => {
        const pending = unread.filter(entry => notificationFeedbackSection(entry, list) === section);
        const submissions = items.filter(item => item.section === section);
        const showMarkAll = section === "approved" && canMarkApprovals;
        if (!pending.length && !submissions.length && !showMarkAll) return null;
        return <section key={section} className="whats-new-group" aria-label={label}>
          <div className="whats-new-group-heading"><h4>{label}</h4>
            {showMarkAll && <button type="button" aria-label="Mark all approval notifications as read"
              disabled={acknowledging || loading || loadingOlder}
              onClick={() => void markRead(() => notifications.acknowledgeApprovals(isApproval))}>Mark all as read</button>}
          </div>
          <ul className="review-list">{pending.map(notificationRow)}{submissions.map(feedbackRow)}</ul>
        </section>;
      })}
      {hasOlder && <div className="review-buttons"><button type="button" disabled={loading || loadingOlder || acknowledging}
        onClick={() => void loadOlder()}>{loadingOlder ? "Loading…" : "Load older unread notifications"}</button></div>}
      {listError ? <p className="review-empty" role="alert">{listError}</p> : loading || !list
        ? <p className="review-empty" role="status">Loading feedback…</p> : !items.length && !unread.length &&
        <p className="review-empty">{actingAs ? "No reviewer notes or change requests." : "No feedback on your syncs yet."}</p>}
      {!!list?.otherSubmissions?.length && <details className="whats-new-other-submissions">
        <summary>Other submissions</summary>
        <p className="review-empty">Open a submission to check its comments.</p>
        <ul className="review-list">{list.otherSubmissions.map(feedbackRow)}</ul>
      </details>}
    </>}
    {notificationError && <p className="review-empty" role="alert">{notificationError}</p>}
  </div>;
}

const whatsNewTabKey = "lyssna-lyrics.whats-new-tab";
type WhatsNewTab = "releases" | "feedback" | "queue" | "pending";
const newsTabs = [
  ["releases", "Releases", "Spotify releases", Disc3],
  ["feedback", "Feedback", "Sync feedback", MessageSquare],
  ["queue", "Wanted", "Wanted", Music2],
  ["pending", "In queue", "In queue", ListMusic],
] as const;

export function WhatsNewPanel({ host, active, onClose, openNative, releaseBadge, notifications, onEdit, onReview, onPlay }: {
  host: Host; active: boolean; onClose(): void; openNative(): void; notifications: LyssnaNotifications;
  releaseBadge?: SpotifyReleaseBadge;
  onReview(id: string, signal: AbortSignal): Promise<void>;
  onEdit(open: ReviewOpen): void; onPlay(uri: string, ms?: number): Promise<void>;
}) {
  const [tab, setTab] = useState<WhatsNewTab>(() => {
    try {
      const saved = localStorage.getItem(whatsNewTabKey);
      if (saved === "feedback" || saved === "queue" || saved === "pending") return saved;
    }
    catch { /* Use the default tab. */ }
    return "releases";
  });
  const [actingAs, setActingAs] = useState(readActAs);
  const { entries, unread, before } = useSyncExternalStore(notifications.subscribe, notifications.snapshot);
  const scroll = useRef<HTMLElement>(null);
  const resetScroll = useCallback(() => { if (scroll.current) scroll.current.scrollTop = 0; }, []);
  function selectTab(next: WhatsNewTab) {
    setTab(next);
    resetScroll();
    try { localStorage.setItem(whatsNewTabKey, next); } catch { /* Keep the tab for this visit. */ }
  }
  useEffect(() => subscribeActAs(() => { setActingAs(readActAs()); resetScroll(); }), [resetScroll]);
  return <aside className="review-panel whats-new-panel" ref={scroll} aria-label="What's New">
    <header className="review-head"><h3>What’s New</h3>
      <button type="button" className="review-icon" aria-label="Close What's New" title="Close" onClick={onClose}><X size={17} /></button>
    </header>
    <div className="review-lanes" role="group" aria-label="What's New sections">
      {newsTabs.map(([id, label, title, Icon]) => {
        const count = id === "feedback" ? unread : 0;
        const name = count ? `${title}, ${count} unread` : title;
        return <button key={id} type="button" className={tab === id ? "active" : ""} aria-pressed={tab === id}
          aria-label={name} title={name} onClick={() => selectTab(id)}>
          <Icon size={16} aria-hidden="true" /><span>{label}</span>
          {count > 0 && <small>{count > 99 ? "99+" : count}</small>}
        </button>;
      })}
    </div>
    {active && tab === "pending" && <PublicReviewQueue host={host} onPlay={onPlay} />}
    {active && tab === "queue" && <SyncQueue host={host} onPlay={onPlay} acting={!!actingAs} resetScroll={resetScroll} />}
    <WhatsNewReleases host={host} active={active && tab === "releases"} scroll={scroll} openNative={openNative} releaseBadge={releaseBadge} />
    <SyncFeedback key={actingAs?.id ?? "self"} host={host} active={active && tab === "feedback"} actingAs={actingAs}
      notifications={notifications} entries={entries} hasOlder={!!before} onEdit={onEdit} onReview={onReview} onPlay={onPlay} resetScroll={resetScroll} />
  </aside>;
}
