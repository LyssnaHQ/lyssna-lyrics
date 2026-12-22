import { Dropdown } from "./dropdown";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, useSyncExternalStore } from "react";
import { BookmarkCheck, BookmarkPlus, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Disc3, Play, RefreshCw, Star, X } from "lucide-react";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { lyssnaRequest } from "./lyssna-api";
import { requestLyssnaLyrics } from "./lyssna-provider";
import { watchLyssnaEvents } from "./creator/review-lock";
import { cataloguePath, type Host, type TtmlTrack } from "./host";
import { ignoredReviews } from "./creator/review-ignore";
import { canReview, isReviewerActivity, pendingReviews, reviewTimeline, reviewTrackInfo, type ReviewSubmission } from "./creator/review-api";
import { TrackArtwork } from "./spotify-artwork";
import { CatalogueLink } from "./track-metadata";
import { useReviewTrack } from "./creator/use-review-track";

type Claim = { id: string; title: string; user: { id: string; username: string }; expires_at: string };
type Item = {
  key: string; cover_url?: string; title: string; artists: string[]; spotify_id?: string; requests: number; listeners: number;
  claim?: Claim; submission?: { id: string; status: string }; reserved?: { reason: string }; high_quality: boolean;
};
type Queue = {
  pools: { pool: number; items: Item[]; total: number }[];
  me?: { id: string; claims: Claim[]; claim_limit: number; can_mark: boolean };
};
type PendingSubmission = Pick<Item, "title" | "artists" | "spotify_id" | "cover_url"> & {
  id: string; song_id: string; submitted_at: string;
};
const submittedDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const pools = ["Requested", "No Apple timing", "Apple line sync", "Apple word sync", "Marked high quality"];
const pageSize = 30;

function wantedTrackId(text: string) {
  const value = text.trim();
  const direct = /^(?:spotify:track:)?([A-Za-z0-9]{22})$/.exec(value);
  if (direct) return direct[1];
  try {
    const url = new URL(value);
    if (url.hostname !== "open.spotify.com" && url.hostname !== "play.spotify.com") return;
    return /\/track\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname)?.[1];
  } catch { return; }
}

async function updateWanted(account: string, route: string, method?: "PUT" | "DELETE", body?: object) {
  const result = await lyssnaAccountRequest("/v1/sync-queue/" + route, body, method, account, true);
  if (!result?.ok) {
    const issue = await result?.json().catch(() => null);
    throw new Error(issue?.message || "Could not update Wanted. Check your sign-in.");
  }
  return result;
}

function artistPath(links: TtmlTrack["artists"] | undefined, name: string, index: number) {
  const matches = (artist: TtmlTrack["artists"][number]) => artist.name.trim().toLowerCase() === name.trim().toLowerCase();
  const artist = links?.[index] && matches(links[index]) ? links[index] : links?.find(matches);
  return cataloguePath(artist?.uri ?? (artist?.id && "spotify:artist:" + artist.id));
}

function QueueRow({ host, item, children, position, onPlay }: {
  host: Host; item: Item | PendingSubmission; position?: number; children?: ReactNode; onPlay(uri: string): void;
}) {
  const row = useRef<HTMLLIElement>(null);
  const id = /^[a-zA-Z0-9]{22}$/.test(item.spotify_id ?? "") ? item.spotify_id : undefined;
  const uri = id && "spotify:track:" + id;
  const cover = item.cover_url?.startsWith("https://") ? item.cover_url : undefined;
  const [failed, setFailed] = useState<string>();
  const source = useMemo(() => id
    ? { proposed_links: [{ platform: "spotify", external_id: id }] } : undefined, [id]);
  const fallback = useReviewTrack(host, !cover || failed === cover ? source : undefined, row);
  const artwork = <TrackArtwork src={cover === failed ? fallback?.cover : cover} loading="lazy"
    onUnavailable={() => setFailed(cover)} />;
  const artists = item.artists?.length ? item.artists : fallback?.artistLinks?.map(artist => artist.name);
  const submitted = "submitted_at" in item ? Date.parse(item.submitted_at) : NaN;
  const status = "submitted_at" in item ? "" : [
    item.reserved && `Reserved. ${item.reserved.reason}`,
    item.submission && (item.submission.status === "pending" ? "In review" : "Changes requested"),
    item.claim && `Claimed by @${item.claim.user.username} until ${new Date(item.claim.expires_at).toLocaleString()}`,
  ].filter(Boolean).join(" · ");
  return <li ref={row} className="whats-new-release wanted-row">
    {id ? <button type="button" className="whats-new-cover" aria-label={`Open ${item.title}`}
      onClick={() => host.navigate("/track/" + id)}>{artwork}</button>
      : <div className="whats-new-cover">{artwork}</div>}
    <div className="whats-new-release-text">
      {uri ? <CatalogueLink host={host} uri={uri} className="whats-new-title">{item.title}</CatalogueLink>
        : <span className="whats-new-title">{item.title}</span>}
      {!!artists?.length && <span title={artists.join(", ")}>{artists.map((name, index) => {
        const path = artistPath(fallback?.artistLinks, name, index);
        const search = "/search/" + encodeURIComponent(name) + "/artists";
        return <Fragment key={index}>{index > 0 && ", "}
          <a href={path ?? search} onClick={async event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            const track = !path && source && !fallback ? await reviewTrackInfo(source, host).catch(() => undefined) : fallback;
            if (row.current) host.navigate(path ?? artistPath(track?.artistLinks, name, index) ?? search);
          }}>{name}</a>
        </Fragment>;
      })}</span>}
      {position && <strong className="pending-position">#{position} in queue</strong>}
      {"submitted_at" in item ? Number.isFinite(submitted) && <small>
        Submitted <time dateTime={item.submitted_at}>{submittedDate.format(submitted)}</time>
      </small> : <small>{item.requests > 0 && `${item.requests} request${item.requests === 1 ? "" : "s"} · `}
        {item.listeners} listener{item.listeners === 1 ? "" : "s"}</small>}
      {status && <small className="wanted-status">{status}</small>}
    </div>
    <div className="wanted-actions">
      {children}
      {uri && <button type="button" className="review-icon" title="Play" aria-label={`Play ${item.title}`}
        onClick={() => onPlay(uri)}><Play size={16} fill="currentColor" /></button>}
    </div>
  </li>;
}

type PendingQueue = {
  items: PendingSubmission[];
  mine: Set<string>;
  reviews?: string[];
  warning?: string;
};

// Cache confirmed participation only. Claims can expire and new comments can arrive between refreshes.
const participated = new Set<string>();

async function startedReviews(rows: ReviewSubmission[], account: string, signal: AbortSignal, queue: PendingQueue) {
  const started = new Set<string>();
  const candidates = rows.values();
  async function check() {
    for (const row of candidates) {
      signal.throwIfAborted();
      const key = account + "/" + row.id;
      if (row.review_lock?.user.id === account || participated.has(key)) {
        started.add(row.id);
        continue;
      }
      try {
        const events = await reviewTimeline(row.id, account);
        if (events.some(event => event.actor_id === account && isReviewerActivity(event))) {
          started.add(row.id);
          participated.add(key);
          if (participated.size > 500) participated.delete(participated.values().next().value!);
        }
      } catch {
        queue.warning = "Could not check all review activity. Some reviews may appear in Public Queue.";
      }
    }
  }
  await Promise.all([check(), check(), check()]);
  return rows.filter(row => started.has(row.id));
}

async function loadPendingQueue(signal: AbortSignal): Promise<PendingQueue> {
  const profile = cachedLyssnaProfile() ?? await readLyssnaProfile().catch(() => undefined);
  const pending = new Map<string, PendingSubmission>();
  let offset = 0;
  while (true) {
    signal.throwIfAborted();
    const response = await lyssnaAccountRequest(`/v1/submissions/pending?limit=100&offset=${offset}`, undefined, undefined, profile?.id, true);
    if (!response || response.status === 401 || response.status === 403) throw new Error("Sign in to Lyssna to see the queue.");
    if (!response.ok) throw new Error();
    const { submissions, total }: { submissions: PendingSubmission[]; total: number } = await response.json();
    if (!Array.isArray(submissions) || !Number.isSafeInteger(total) || total < 0) throw new Error();
    for (const item of submissions) pending.set(item.id, item);
    offset += submissions.length;
    if (!submissions.length || offset >= total) break;
  }

  // Public pages arrive newest first. Rank before splitting so hidden or ignored rows still count.
  const items = [...pending.values()].reverse();
  const mine = new Set<string>();
  const queue: PendingQueue = { items, mine };
  if (!items.length) return queue;
  signal.throwIfAborted();
  if (!profile?.id) return { ...queue, warning: "Could not load your account. Showing the public queue." };
  if (canReview(profile.role)) {
    try {
      // The two reviewer lanes cap at 200 each. The pending filter supports pagination.
      const submissions = new Map<string, ReviewSubmission>();
      for (let start = 0; start < items.length; start += 200) {
        signal.throwIfAborted();
        const page = await pendingReviews(profile.id, start, 200);
        for (const row of page) if (pending.has(row.id)) submissions.set(row.id, row);
        if (page.length < 200) break;
      }
      const candidates: ReviewSubmission[] = [];
      for (const row of submissions.values()) {
        if (row.submitter_id === profile.id) mine.add(row.id);
        else if (!row.review_lock || row.review_lock.user.id === profile.id) candidates.push(row);
      }
      const reviews = await startedReviews(candidates, profile.id, signal, queue);
      queue.reviews = reviews.sort((a, b) => Number(b.priority) - Number(a.priority) ||
        Date.parse(a.priority_at ?? a.submitted_at) - Date.parse(b.priority_at ?? b.submitted_at)).map(row => row.id);
      if (submissions.size === items.length) return queue;
    } catch (error) {
      queue.warning = error instanceof Error ? error.message : "Could not load reviews to check.";
    }
  }

  try {
    signal.throwIfAborted();
    const response = await lyssnaAccountRequest("/v1/me/submissions?limit=200", undefined, undefined, profile.id, true);
    if (!response?.ok) throw new Error();
    const history: ReviewSubmission[] = await response.json();
    for (const item of history) if (pending.has(item.id)) mine.add(item.id);
    // Account history stops at 200. Only check older pending rows beyond that window.
    if (history.length === 200) {
      const cutoff = Date.parse(history[199].submitted_at);
      for (const item of items) {
        if (Date.parse(item.submitted_at) > cutoff) break;
        if (mine.has(item.id) || queue.reviews?.includes(item.id)) continue;
        signal.throwIfAborted();
        const detail = await lyssnaAccountRequest("/v1/submissions/" + encodeURIComponent(item.id), undefined, undefined, profile.id, true);
        if (detail?.status === 404) continue;
        if (!detail?.ok) throw new Error();
        if ((await detail.json()).submitter_id === profile.id) mine.add(item.id);
      }
    }
  } catch {
    queue.warning = "Some of your submissions may appear in Public Queue. Try refreshing.";
  }
  return queue;
}

export function PendingQueuePanel({ host, onPlay, onReview, onClose }: {
  host: Host; onPlay(uri: string): Promise<void>; onReview(id: string, signal: AbortSignal): Promise<void>; onClose(): void;
}) {
  const [queue, setQueue] = useState<PendingQueue>();
  const [generation, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState<string>();
  const request = useRef<AbortController>(undefined);
  const ignored = useSyncExternalStore(ignoredReviews.subscribe, ignoredReviews.all);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setLoading(true);
    setError("");
    void loadPendingQueue(signal).then(result => {
      if (!signal.aborted) setQueue(result);
    }).catch(error => {
      if (!signal.aborted) setError(error.message || "Could not load pending songs. Try refreshing.");
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [generation]);

  async function openReview(id: string) {
    const signal = request.current?.signal;
    if (!signal || opening) return;
    setOpening(id);
    setError("");
    try { await onReview(id, signal); }
    catch (error) {
      if (!signal.aborted) setError(error instanceof Error ? error.message : "Could not open review.");
    } finally { if (!signal.aborted) setOpening(undefined); }
  }

  const items = queue?.items ?? [];
  const byId = new Map(items.map((item, index) => [item.id, { item, position: index + 1 }]));
  const mine = items.filter(item => queue?.mine.has(item.id));
  const reviews = (queue?.reviews ?? []).flatMap(id => {
    const row = byId.get(id);
    return row && !ignored.has(id) && !queue?.mine.has(id) ? [row.item] : [];
  });
  const assigned = new Set([...mine, ...reviews].map(item => item.id));
  const remaining = items.filter(item => !assigned.has(item.id));
  function section(title: string, rows: PendingSubmission[], kind: "mine" | "review" | "public") {
    return <section className="pending-section" aria-label={title}>
      <div className="whats-new-group-heading"><h4>{title}</h4><span>{rows.length}</span></div>
      {kind === "mine" && <p className="review-empty">Position by wait time, oldest first. Review order may vary.</p>}
      {rows.length ? <ul className="review-list">
        {rows.map(item => <QueueRow key={item.id} host={host} item={item}
          position={kind === "mine" ? byId.get(item.id)?.position : undefined}
          onPlay={uri => void onPlay(uri).catch(() => setError("Could not play this track."))}>
          {kind === "review" && <button type="button" className="review-icon" title="Open review"
            aria-label={`Review ${item.title}`} disabled={!!opening || loading} aria-busy={opening === item.id}
            onClick={() => void openReview(item.id)}><ClipboardCheck size={17} /></button>}
        </QueueRow>)}
      </ul> : <p className="review-empty">{items.length ? "No other submissions waiting." : "No lyrics are awaiting review."}</p>}
    </section>;
  }

  return <aside className="review-panel whats-new-panel" aria-label="In queue">
    <header className="review-head">
      <h3>Awaiting review{queue && ` (${items.length})`}</h3>
      <button type="button" className="review-icon" title="Refresh queue" aria-label="Refresh queue"
        disabled={loading || !!opening} onClick={() => refresh(n => n + 1)}><RefreshCw size={15} /></button>
      <button type="button" className="review-icon" aria-label="Close queue" onClick={onClose}><X size={17} /></button>
    </header>
    <div className="whats-new-pane sync-queue">
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading songs...</p>}
      {queue?.warning && <p role="status">{queue.warning}</p>}
      {!!mine.length && section("Your Pending Reviews", mine, "mine")}
      {!!reviews.length && section("Reviews to Check", reviews, "review")}
      {queue && section("Public Queue", remaining, "public")}
    </div>
  </aside>;
}

export function SyncQueue({ host, onPlay, acting, resetScroll }: {
  host: Host;
  onPlay(uri: string): Promise<void>; acting: boolean; resetScroll(): void;
}) {
  const account = useSyncExternalStore(subscribeLyssnaAccount, () => cachedLyssnaProfile()?.id);
  const signed = useSyncExternalStore(subscribeLyssnaAccount, hasLyssnaSession);
  const [filter, setFilter] = useState(0);
  const [offset, setOffset] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [data, setData] = useState<Queue>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const refresh = () => setGeneration(n => n + 1);
  const pool = Math.min(filter, 3);
  const path = `/v1/sync-queue?pool=${pool}&offset=${offset}&limit=${pageSize}${filter === 4 ? "&hidden=true" : ""}`;
  useEffect(() => {
    setData(undefined);
    setNotice("");
    setError("");
    resetScroll();
  }, [account, signed, path, resetScroll]);
  useEffect(() => {
    if (!signed || !account) return;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, 350);
    };
    let first = true;
    const stop = watchLyssnaEvents("/v1/sync-queue/events", event => {
      if (event === "changed") schedule();
    }, () => { if (!first) schedule(); first = false; });
    return () => { stop(); window.clearTimeout(timer); };
  }, [account, signed]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError("");
    void (async () => {
      if (signed && !account) await readLyssnaProfile();
      if (!live) return;
      const response = signed ? await lyssnaAccountRequest(path, undefined, undefined, account, true)
        : await lyssnaRequest(path, { waitForInstall: true, revalidate: true });
      if (!response?.ok) throw new Error("Could not load Wanted. Try refreshing.");
      const next: Queue = await response.json();
      if (live) setData(next);
    })().catch(err => { if (live) setLoadError(String(err.message ?? err)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [path, generation, account, signed]);
  const me = data?.me;
  const limit = me && me.claim_limit >= 0 && me.claims.length >= me.claim_limit;
  const page = data?.pools.find(p => p.pool === pool);
  const run = async (action: () => Promise<unknown>) => {
    if (busy || acting) return;
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); refresh(); }
  };
  const change = (route: string, method?: "PUT" | "DELETE", body?: object) => {
    if (me && me.id === account) return run(() => updateWanted(me.id, route, method, body));
  };
  const submitLink = (action: "claim" | "ask") => run(async () => {
    const id = wantedTrackId(link);
    if (!id) throw new Error("Paste a Spotify song link, track URI or track ID.");
    if (action === "ask") {
      const requests = await requestLyssnaLyrics({ id });
      setNotice(`Lyrics requested. ${requests} request${requests === 1 ? "" : "s"} for this song.`);
    } else {
      if (!signed || !me || me.id !== account || limit) return;
      const response = await lyssnaRequest("/v1/tracks/spotify/" + id, { waitForInstall: true });
      const track = await response?.json().catch(() => null);
      const isrc = response?.ok ? track?.isrcs?.[0] : response?.status === 503 ? await host.lookupIsrc(id) : undefined;
      if (!isrc) throw new Error(track?.message || "Could not find a recording code for this song.");
      const result = await updateWanted(me.id, "claims", undefined, { isrc });
      const claim: Claim = await result.json();
      setNotice(`You claimed ${claim.title} until ${new Date(claim.expires_at).toLocaleString()}.`);
    }
    setLink("");
  });
  const release = (claim: Claim) => <button className="review-icon saved" disabled={busy || acting}
    title="Release claim" aria-label={`Release claim on ${claim.title}`}
    onClick={() => void change("claims/" + encodeURIComponent(claim.id), "DELETE")}><BookmarkCheck size={17} /></button>;
  return <section className="whats-new-pane sync-queue">
    <div className="whats-new-controls">
      <Dropdown value={filter} aria-label="Wanted category" onChange={choice => {
        setFilter(Number(choice)); setOffset(0);
      }}>
        {pools.map((name, i) => (i !== 4 || me?.can_mark || filter === 4) && <option key={i} value={i}>{name}</option>)}
      </Dropdown>
      <button className="review-icon" title="Refresh Wanted" aria-label="Refresh Wanted" disabled={loading} onClick={refresh}><RefreshCw size={15} /></button>
    </div>
    {!acting && <form className="wanted-link" onSubmit={event => {
      event.preventDefault();
      void submitLink("ask");
    }}>
      <input aria-label="Spotify song link" placeholder="Paste a Spotify song link" value={link} disabled={busy}
        onChange={event => { setLink(event.target.value); setError(""); setNotice(""); }} />
      <button type="button" disabled={busy || !link.trim() || !signed || !me || limit}
        title={limit ? "Claim limit reached" : "Claim for 24 hours without requesting lyrics"}
        onClick={() => void submitLink("claim")}>Claim</button>
      <button type="submit" disabled={busy || !link.trim()} title="Request lyrics">Ask</button>
    </form>}
    {notice && <p role="status">{notice}</p>}
    {acting ? <p>Switch back to your own account to manage claims.</p> : !signed ?
      <p>Sign in to Lyssna to claim songs for 24 hours.</p> : me && <details>
        <summary><ChevronDown size={15} /> My claims ({me.claims.length}{me.claim_limit >= 0 && `/${me.claim_limit}`})</summary>
        {me.claims.map(claim => <div key={claim.id} className="whats-new-controls wanted-claim">
          <div className="whats-new-release-text">
            <span className="whats-new-title">{claim.title}</span>
            <small>Until {new Date(claim.expires_at).toLocaleString()}</small>
          </div>{release(claim)}
        </div>)}
        {!me.claims.length && <p className="review-empty">Use the bookmark to claim a song for 24 hours.</p>}
      </details>}
    {(error || loadError) && <p role="alert">{error || loadError}</p>}
    {!data && !loadError && <p className="review-empty" role="status">Loading Wanted...</p>}
    {page && page.items.length > 0 && <ul className="review-list">
      {page.items.map(item => {
        const quality = item.high_quality ? "Remove high quality mark" : "Mark high quality";
        return <QueueRow key={item.key} host={host} item={item}
          onPlay={uri => void onPlay(uri).catch(() => setError("Could not play this track."))}>
          {!acting && pool === 3 && me?.can_mark && <button className={`review-icon${item.high_quality ? " saved" : ""}`}
            title={quality} aria-label={`${quality} · ${item.title}`} aria-pressed={item.high_quality} disabled={busy}
            onClick={() => void change("high-quality/" + encodeURIComponent(item.key), item.high_quality ? "DELETE" : "PUT")}>
            <Star size={16} fill={item.high_quality ? "currentColor" : "none"} /></button>}
          {!acting && me && (item.claim ? item.claim.user.id === me.id && release(item.claim)
            : !item.reserved && !item.submission && <button className="review-icon" disabled={busy || limit}
              title={limit ? "Claim limit reached" : "Claim for 24 hours"} aria-label={`Claim ${item.title} for 24 hours`}
              onClick={() => void change("claims", undefined, { isrc: item.key })}><BookmarkPlus size={17} /></button>)}
        </QueueRow>;
      })}
    </ul>}
    {data && !page?.items.length && <p className="review-empty"><Disc3 size={14} /> No songs on this page.</p>}
    {(offset > 0 || (page && page.total > pageSize)) && <div className="whats-new-controls wanted-pages">
      <button className="review-icon" aria-label="Previous page" disabled={!offset || loading} onClick={() => setOffset(offset - pageSize)}><ChevronLeft size={17} /></button>
      {page && !!page.items.length && <span>{offset + 1}-{offset + page.items.length} of {page.total}</span>}
      <button className="review-icon" aria-label="Next page" disabled={loading || !page || offset + pageSize >= page.total} onClick={() => setOffset(offset + pageSize)}><ChevronRight size={17} /></button>
    </div>}
  </section>;
}
