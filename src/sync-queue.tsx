import { ignoreFailure } from "./ignore-failure";
import { dateAndTime } from "./local-date";
import { preventDefault } from "./listen";
import { ReviewSkeleton } from "./review-skeleton";
import { ClipboardSection } from "./clipboard-section";
import { Dropdown } from "./dropdown";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, useSyncExternalStore } from "react";
import { BookmarkCheck, BookmarkPlus, ChevronLeft, ChevronRight, Disc3, Link2, ListFilter, Play, Star } from "lucide-react";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { lyssnaRequest } from "./lyssna-api";
import { requestLyssnaLyrics } from "./lyssna-provider";
import { watchLyssnaEvents } from "./lyssna-events";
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
export type PendingSubmission = Pick<Item, "title" | "artists" | "spotify_id" | "cover_url"> & {
  id: string; song_id: string; submitted_at: string;
};
const pools = [
  [0, "Requested"], [1, "No Apple timing"], [2, "Apple line sync"], [3, "Apple word sync"], [4, "Marked high quality"],
] as const;
const publicPools = pools.filter(([id]) => id !== 4);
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

export function QueueRow({ host, item, children, position, onPlay }: {
  host: Host; item: Item | PendingSubmission; position?: number | "blocked"; children?: ReactNode; onPlay(uri: string): void;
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
            preventDefault(event);
            const track = !path && source && !fallback ? await reviewTrackInfo(source, host).catch(ignoreFailure) : fallback;
            if (row.current) host.navigate(path ?? artistPath(track?.artistLinks, name, index) ?? search);
          }}>{name}</a>
        </Fragment>;
      })}</span>}
      {position && <strong className="pending-position">
        {position === "blocked" ? "Waiting on your changes" : `Estimated #${position} in queue`}
      </strong>}
      {"submitted_at" in item ? Number.isFinite(submitted) && <small>
        Submitted <time dateTime={item.submitted_at}>{dateAndTime(submitted)}</time>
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

export function SyncQueue({ host, onPlay, acting, active, revision, children }: {
  revision: number;
  children: ReactNode;
  host: Host;
  onPlay(uri: string): Promise<void>; acting: boolean; active: boolean;
}) {
  const account = useSyncExternalStore(subscribeLyssnaAccount, () => cachedLyssnaProfile()?.id);
  const signed = useSyncExternalStore(subscribeLyssnaAccount, hasLyssnaSession);
  const [wanted, setWanted] = useState(false);
  const enabled = active && (wanted || (signed && !!account && !acting));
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
  const loaded = useRef({ path: "", revision: -1, generation: -1, at: 0 });
  const refresh = () => setGeneration(n => n + 1);
  const pool = Math.min(filter, 3);
  const path = `/v1/sync-queue?pool=${pool}&offset=${offset}&limit=${pageSize}${filter === 4 ? "&hidden=true" : ""}`;
  useEffect(() => {
    setData(previous => signed && account && previous?.me?.id === account ? { me: previous.me, pools: [] } : undefined);
    setNotice("");
    setError("");
    loaded.current.at = 0;
  }, [account, signed, path]);
  useEffect(() => {
    if (!enabled || !signed || !account) return;
    let timer: number | undefined;
    const schedule = () => {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => { timer = undefined; refresh(); }, Math.max(1500, loaded.current.at + 15_000 - Date.now()));
    };
    let first = true;
    const stop = watchLyssnaEvents("/v1/sync-queue/events", event => {
      if (event === "changed") schedule();
    }, () => { if (!first) schedule(); first = false; });
    return () => { stop(); window.clearTimeout(timer); };
  }, [account, signed, enabled]);
  useEffect(() => {
    if (!enabled) return;
    if (loaded.current.path === path && loaded.current.revision === revision && loaded.current.generation === generation && Date.now() - loaded.current.at < 15_000) return;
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
      if (live) {
        loaded.current = { path, revision, generation, at: Date.now() };
        if (next.me) next.me.claims = next.me.claims.filter(claim => Date.parse(claim.expires_at) > Date.now());
        setData(next);
      }
    })().catch(err => { if (live) setLoadError(String(err.message ?? err)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [path, revision, generation, account, signed, enabled]);
  const me = signed && data?.me?.id === account ? data?.me : undefined;
  useEffect(() => {
    if (!active || acting || !me?.claims.length) return;
    const expiry = Math.min(...me.claims.map(claim => Date.parse(claim.expires_at)));
    if (!Number.isFinite(expiry)) return;
    const timer = window.setTimeout(() => {
      setData(current => current?.me === me
        ? { ...current, me: { ...me, claims: me.claims.filter(claim => Date.parse(claim.expires_at) > Date.now()) } }
        : current);
    }, Math.max(0, expiry - Date.now()) + 500);
    return () => window.clearTimeout(timer);
  }, [active, acting, me]);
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
  return <>
    {!acting && me && me.claims.length > 0 && <ClipboardSection title="My Claims" count={me.claims.length}>
      {() => <div className="whats-new-pane sync-queue">
        {me.claims.map(claim => <div key={claim.id} className="whats-new-controls wanted-claim">
          <div className="whats-new-release-text">
            <span className="whats-new-title">{claim.title}</span>
            <small>Until {new Date(claim.expires_at).toLocaleString()}</small>
          </div>{release(claim)}
        </div>)}
        {me.claim_limit >= 0 && <p className="review-empty">{me.claims.length} of {me.claim_limit} claims used</p>}
        {(error || loadError) && <p role="alert">{error || loadError}</p>}
      </div>}
    </ClipboardSection>}
    {children}
    <ClipboardSection title="Wanted" collapsed onExpand={setWanted} onRefresh={refresh} refreshing={loading}>
    {() => <section className="whats-new-pane sync-queue wanted-pane">
      <div className="wanted-category">
        <ListFilter size={16} aria-hidden="true" />
        <Dropdown aria-label="Wanted category" value={filter} onChange={choice => {
          setFilter(Number(choice)); setOffset(0);
        }} options={me?.can_mark || filter === 4 ? pools : publicPools} />
      </div>
    {!acting && <form className="wanted-link" onSubmit={event => {
      preventDefault(event);
      void submitLink("ask");
    }}>
      <Link2 size={16} aria-hidden="true" />
      <input aria-label="Spotify song link" placeholder="Spotify song link or ID" value={link} disabled={busy}
        onChange={event => { setLink(event.target.value); setError(""); setNotice(""); }} />
      <button type="button" disabled={busy || !link.trim() || !signed || !me || limit}
        title={limit ? "Claim limit reached" : "Claim for 24 hours without requesting lyrics"}
        onClick={() => void submitLink("claim")}>Claim</button>
      <button type="submit" disabled={busy || !link.trim()} title="Request lyrics">Ask</button>
    </form>}
    {notice && <p role="status">{notice}</p>}
    {(error || loadError) && <p role="alert">{error || loadError}</p>}
    {!page && loading && !loadError && <ReviewSkeleton rows={5} label="Loading Wanted" />}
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
    {data && !loading && !loadError && !page?.items.length && <p className="review-empty"><Disc3 size={14} /> No songs on this page.</p>}
    {(offset > 0 || (page && page.total > pageSize)) && <div className="whats-new-controls wanted-pages">
      <button className="review-icon" aria-label="Previous page" disabled={!offset || loading} onClick={() => setOffset(offset - pageSize)}><ChevronLeft size={17} /></button>
      {page && !!page.items.length && <span>{offset + 1}-{offset + page.items.length} of {page.total}</span>}
      <button className="review-icon" aria-label="Next page" disabled={loading || !page || offset + pageSize >= page.total} onClick={() => setOffset(offset + pageSize)}><ChevronRight size={17} /></button>
    </div>}
    </section>}
    </ClipboardSection>
  </>;
}
