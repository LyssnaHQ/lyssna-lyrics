import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, FilePenLine, MessageSquare, RefreshCw, X } from "lucide-react";
import type { Host } from "./host";
import { cachedLyssnaProfile, hasLyssnaSession, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { readActAs, subscribeActAs, type ActAs } from "./lyssna-act-as";
import { TrackArtwork } from "./spotify-artwork";
import { reviewDecisionLabel, reviewTrackInfo, revisionTtml, type ReviewTrack } from "./creator/review-api";
import type { ReviewOpen } from "./creator/review-editor";
import { canReviseSubmission, listSyncFeedback, readSyncFeedback, syncFeedbackChanged, type SyncFeedbackItem, type SyncFeedbackList } from "./creator/submission-feedback";
import { newsDate, WhatsNewReleases } from "./whats-new-releases";

const timestampPattern = /(?<![\d:])(?:\d{1,3}:)?\d{1,3}:[0-5]\d(?:[.,]\d{1,3})?(?![\d:])/g;

function FeedbackText({ body, seek }: { body: string; seek?: (ms: number) => void }) {
  if (!seek) return <p className="whats-new-feedback-text">{body}</p>;
  const parts = [];
  let end = 0;
  for (const match of body.matchAll(timestampPattern)) {
    const start = match.index;
    const stamp = match[0];
    const seconds = stamp.replace(",", ".").split(":").reduce((total, value) => total * 60 + Number(value), 0);
    parts.push(body.slice(end, start), <button type="button" key={start} title={`Jump to ${stamp}`} onClick={() => seek(Math.round(seconds * 1000))}>{stamp}</button>);
    end = start + stamp.length;
  }
  return <p className="whats-new-feedback-text">{parts}{body.slice(end)}</p>;
}

type FeedbackDetail = Awaited<ReturnType<typeof readSyncFeedback>>;

function SyncFeedback({ host, active, actingAs, onEdit, onSeek, resetScroll }: {
  host: Host; active: boolean; actingAs?: ActAs; onEdit(open: ReviewOpen): void; onSeek(uri: string, ms: number): Promise<void>; resetScroll(): void;
}) {
  const [signedIn, setSignedIn] = useState(hasLyssnaSession);
  const [accountGeneration, setAccountGeneration] = useState(0);
  const [list, setList] = useState<SyncFeedbackList>();
  const [listError, setListError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [detailId, setDetailId] = useState<string>();
  const [detail, setDetail] = useState<FeedbackDetail>();
  const [track, setTrack] = useState<ReviewTrack>();
  const [detailError, setDetailError] = useState<string>();
  const [opening, setOpening] = useState(false);
  const listRequest = useRef(0);
  const detailRequest = useRef(0);
  const editRequest = useRef(0);
  const lastLoaded = useRef(0);
  const account = useRef(cachedLyssnaProfile()?.id);
  const ttml = useRef<{ id: string; text: Promise<string> } | undefined>(undefined);
  useLayoutEffect(() => () => {
    listRequest.current++;
    detailRequest.current++;
    editRequest.current++;
  }, []);
  const refresh = useCallback(async () => {
    const request = ++listRequest.current;
    setLoading(true);
    setListError(undefined);
    try {
      await readLyssnaProfile();
      if (request !== listRequest.current) return;
      account.current = cachedLyssnaProfile()?.id;
      const next = await listSyncFeedback(actingAs);
      if (request !== listRequest.current) return;
      lastLoaded.current = Date.now();
      setList(next);
    } catch (error) {
      if (request === listRequest.current) setListError(error instanceof Error ? error.message : "Couldn’t load sync feedback.");
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, [actingAs]);

  const openDetail = useCallback(async (id: string) => {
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
    lastLoaded.current = 0;
    listRequest.current++;
    detailRequest.current++;
    editRequest.current++;
    ttml.current = undefined;
    setList(undefined);
    setLoading(false);
    setListError(undefined);
    setDetailId(undefined);
    setDetail(undefined);
    setTrack(undefined);
    setDetailError(undefined);
    setOpening(false);
  }), []);

  useEffect(() => {
    if (signedIn && active && (Date.now() - lastLoaded.current >= 30_000)) void refresh();
  }, [signedIn, active, refresh, accountGeneration]);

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
    detailRequest.current++;
    editRequest.current++;
    setDetailId(undefined);
    setOpening(false);
    resetScroll();
  };

  const submitter = detail?.submission;
  const editable = !!submitter && canReviseSubmission(submitter);
  const edit = async (seekMs?: number) => {
    if (!submitter || !track?.uri || !editable || !submitter.head_revision_id) return;
    const id = ++editRequest.current;
    const revision = submitter.head_revision_id;
    setOpening(true);
    setDetailError(undefined);
    try {
      if (ttml.current?.id !== revision) ttml.current = { id: revision, text: revisionTtml(revision) };
      const text = await ttml.current.text;
      if (id !== editRequest.current || readActAs()?.id !== actingAs?.id) return;
      onEdit({ submission: submitter, submitterId: submitter.submitter_id, uri: track.uri, ttml: text, resumeDraft: true, seekMs });
    } catch (error) {
      if (ttml.current?.id === revision) ttml.current = undefined;
      if (id === editRequest.current) setDetailError(error instanceof Error ? error.message : "Couldn’t open these lyrics in the editor.");
    } finally {
      if (id === editRequest.current) setOpening(false);
    }
  };

  const seek = track?.uri ? (ms: number) => {
    if (editable) void edit(ms);
    else if (track.uri) void onSeek(track.uri, ms).catch((error: unknown) =>
      setDetailError(error instanceof Error ? error.message : "Couldn’t jump to this timestamp."));
  } : undefined;

  const rows = (items: SyncFeedbackItem[]) => <ul className="review-list">{items.map(item => {
    const date = newsDate(item.date);
    return <li key={item.id}>
      <button type="button" className="whats-new-feedback-row" onClick={() => void openDetail(item.id)}>
        <MessageSquare size={18} aria-hidden="true" />
        <span className="review-song"><strong>{item.title}</strong><small>{item.label}{date && ` · ${date}`}</small></span>
      </button>
    </li>;
  })}</ul>;

  return <div className="whats-new-pane" hidden={!active}>
    {signedIn && actingAs && <p className="review-empty" role="status">Acting as {actingAs.username}</p>}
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
          {editable && track?.uri && <button type="button" disabled={opening} onClick={() => void edit()}><FilePenLine size={15} /> Open in editor</button>}
          <a href={`https://lyssna.org/submission?id=${encodeURIComponent(detailId)}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Open on site</a>
        </div>
        <section className="whats-new-feedback-notes" aria-label="Reviewer feedback">
          {submitter.decision_note?.trim() && <div><h4>Reviewer note</h4><FeedbackText body={submitter.decision_note} seek={seek} /></div>}
          {detail.comments.map(comment => <article key={comment.id}>
            <h4>{comment.author_name ?? "Lyssna user"} <small>{newsDate(comment.created_at)}</small></h4>
            <FeedbackText body={comment.body} seek={seek} />
          </article>)}
          {!submitter.decision_note?.trim() && !detail.comments.length && <p className="review-empty">No comments on this submission yet.</p>}
        </section>
      </>}
      {detailError && <p className="review-notice" role="alert">{detailError}</p>}
    </> : <>
      <div className="whats-new-controls"><h4>{actingAs ? "Submission feedback" : "Feedback on your submissions"}</h4>
        <button type="button" className="review-icon" aria-label="Refresh feedback" title="Refresh feedback" disabled={loading}
          onClick={() => void refresh()}><RefreshCw size={15} /></button>
      </div>
      {!!list?.items.length && rows(list.items)}
      {listError ? <p className="review-empty" role="alert">{listError}</p> : loading || !list
        ? <p className="review-empty" role="status">Loading feedback…</p> : !list.items.length &&
        <p className="review-empty">{actingAs ? "No reviewer notes or change requests." : "No feedback on your syncs yet."}</p>}
      {!!list?.otherSubmissions?.length && <details className="whats-new-other-submissions">
        <summary>Other submissions</summary>
        <p className="review-empty">Open a submission to check its comments.</p>
        {rows(list.otherSubmissions)}
      </details>}
    </>}
  </div>;
}

export function WhatsNewPanel({ host, active, onClose, openNative, onEdit, onSeek }: {
  host: Host; active: boolean; onClose(): void; openNative(): void; onEdit(open: ReviewOpen): void; onSeek(uri: string, ms: number): Promise<void>;
}) {
  const [tab, setTab] = useState<"releases" | "feedback">("releases");
  const [actingAs, setActingAs] = useState(readActAs);
  const scroll = useRef<HTMLElement>(null);
  const resetScroll = useCallback(() => { if (scroll.current) scroll.current.scrollTop = 0; }, []);
  useEffect(() => subscribeActAs(() => { setActingAs(readActAs()); resetScroll(); }), [resetScroll]);
  return <aside className="review-panel whats-new-panel" ref={scroll} aria-label="What's New">
    <header className="review-head"><h3>What’s New</h3>
      <button type="button" className="review-icon" aria-label="Close What's New" title="Close" onClick={onClose}><X size={17} /></button>
    </header>
    <div className="review-lanes" role="group" aria-label="What's New sections">
      <button type="button" className={tab === "releases" ? "active" : ""} aria-pressed={tab === "releases"}
        onClick={() => { setTab("releases"); resetScroll(); }}>Spotify releases</button>
      <button type="button" className={tab === "feedback" ? "active" : ""} aria-pressed={tab === "feedback"}
        onClick={() => { setTab("feedback"); resetScroll(); }}>Sync feedback</button>
    </div>
    <WhatsNewReleases host={host} active={active && tab === "releases"} scroll={scroll} openNative={openNative} />
    <SyncFeedback key={actingAs?.id ?? "self"} host={host} active={active && tab === "feedback"} actingAs={actingAs}
      onEdit={onEdit} onSeek={onSeek} resetScroll={resetScroll} />
  </aside>;
}
