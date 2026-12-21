import { Dropdown } from "./dropdown";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, useSyncExternalStore } from "react";
import { BookmarkCheck, BookmarkPlus, ChevronDown, ChevronLeft, ChevronRight, Disc3, Play, RefreshCw, Star, X } from "lucide-react";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { lyssnaRequest } from "./lyssna-api";
import { requestLyssnaLyrics } from "./lyssna-provider";
import { watchLyssnaEvents } from "./creator/review-lock";
import { cataloguePath, type Host, type TtmlTrack } from "./host";
import { reviewTrackInfo } from "./creator/review-api";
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

function QueueRow({ host, item, children, onPlay }: {
  host: Host; item: Item | PendingSubmission; children?: ReactNode; onPlay(uri: string): void;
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

export function PendingQueuePanel({ host, onPlay, onClose }: { host: Host; onPlay(uri: string): Promise<void>; onClose(): void }) {
  const [page, setPage] = useState<{ items: PendingSubmission[]; total: number; next: number }>();
  const [request, load] = useState({ offset: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    const { offset } = request;
    void lyssnaAccountRequest(`/v1/submissions/pending?limit=25&offset=${offset}`, undefined, undefined, undefined, true)
      .then(async response => {
        if (signal.aborted) return;
        if (!response || response.status === 401 || response.status === 403) {
          setPage(undefined);
          setError("Sign in to Lyssna to see the queue.");
          return;
        }
        if (!response.ok) throw new Error();
        const { submissions, total }: { submissions: PendingSubmission[]; total: number } = await response.json();
        if (!Array.isArray(submissions) || !Number.isSafeInteger(total) || total < 0) throw new Error();
        if (signal.aborted) return;
        setPage(previous => {
          // The queue can shift between pages. Advance by raw rows consumed,
          // keeping separate submissions for the same song in server order.
          const unique = new Map<string, PendingSubmission>();
          if (offset && total) for (const item of previous?.items ?? []) unique.set(item.id, item);
          for (const item of submissions) unique.set(item.id, item);
          return { items: [...unique.values()], total, next: submissions.length ? offset + submissions.length : total };
        });
      })
      .catch(() => { if (!signal.aborted) setError("Could not load pending songs. Try refreshing."); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request]);

  return <aside className="review-panel whats-new-panel" aria-label="In queue">
    <header className="review-head">
      <h3>Awaiting review{page && ` (${page.total})`}</h3>
      <button type="button" className="review-icon" title="Refresh queue" aria-label="Refresh queue"
        disabled={loading} onClick={() => load({ offset: 0 })}><RefreshCw size={15} /></button>
      <button type="button" className="review-icon" aria-label="Close queue" onClick={onClose}><X size={17} /></button>
    </header>
    <section className="whats-new-pane sync-queue">
      <p className="review-empty">Newest submissions first. Updates can take up to a minute.</p>
      {page?.total === 0 && <p className="review-empty">No lyrics are awaiting review.</p>}
      {!!page?.items.length && <ul className="review-list">
        {page.items.map(item => <QueueRow key={item.id} host={host} item={item}
          onPlay={uri => void onPlay(uri).catch(() => setError("Could not play this track."))} />)}
      </ul>}
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading songs...</p>}
      {page && page.next < page.total && <button type="button" disabled={loading}
        onClick={() => load({ offset: page.next })}>Load more</button>}
    </section>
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
