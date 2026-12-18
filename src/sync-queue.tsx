import { Dropdown } from "./dropdown";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Play, RefreshCw } from "lucide-react";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { lyssnaRequest } from "./lyssna-api";
import { watchLyssnaEvents } from "./creator/review-lock";

type Claim = { id: string; title: string; user: { id: string; username: string }; expires_at: string };
type Item = {
  key: string; title: string; artists: string[]; spotify_id?: string; requests: number; listeners: number;
  claim?: Claim; submission?: { status: string }; reserved?: { reason: string }; high_quality: boolean;
};
type Queue = {
  pools: { pool: number; items: Item[]; total: number }[];
  me?: { id: string; claims: Claim[]; claim_limit: number; can_mark: boolean };
};
const pools = ["Requested", "No Apple timing", "Apple line sync", "Apple word sync", "Marked high quality"];
const pageSize = 30;

export function SyncQueue({ onPlay, acting, resetScroll }: {
  onPlay(uri: string): Promise<void>; acting: boolean; resetScroll(): void;
}) {
  const account = useSyncExternalStore(subscribeLyssnaAccount, () => cachedLyssnaProfile()?.id);
  const signed = useSyncExternalStore(subscribeLyssnaAccount, hasLyssnaSession);
  const [filter, setFilter] = useState(0);
  const [offset, setOffset] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [data, setData] = useState<Queue>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const refresh = () => setGeneration(n => n + 1);
  const pool = Math.min(filter, 3);
  const path = `/v1/sync-queue?pool=${pool}&offset=${offset}&limit=${pageSize}${filter === 4 ? "&hidden=true" : ""}`;
  useEffect(() => {
    setData(undefined);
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
    setLoadError("");
    void (async () => {
      if (signed && !account) await readLyssnaProfile();
      if (!live) return;
      const response = signed ? await lyssnaAccountRequest(path, undefined, undefined, account, true)
        : await lyssnaRequest(path, { waitForInstall: true, revalidate: true });
      if (!response?.ok) throw new Error("Could not load the sync queue. Try refreshing.");
      const next: Queue = await response.json();
      if (live) setData(next);
    })().catch(err => { if (live) setLoadError(String(err.message ?? err)); });
    return () => { live = false; };
  }, [path, generation, account, signed]);
  const me = data?.me;
  const page = data?.pools.find(p => p.pool === pool);
  const change = async (route: string, method?: "PUT" | "DELETE", body?: object) => {
    if (busy || acting || !me || me.id !== account) return;
    setBusy(true);
    setError("");
    try {
      const result = await lyssnaAccountRequest("/v1/sync-queue/" + route, body, method, me.id, true);
      if (!result?.ok) {
        const issue = await result?.json().catch(() => null);
        throw new Error(issue?.message || "Could not update the queue. Check your sign-in.");
      }
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); refresh(); }
  };
  const release = (claim: Claim) => <button disabled={busy || acting}
    onClick={() => void change("claims/" + encodeURIComponent(claim.id), "DELETE")}>Release</button>;
  return <section className="whats-new-pane sync-queue">
    <div className="whats-new-controls">
      <Dropdown value={filter} aria-label="Sync queue category" onChange={choice => {
        setFilter(Number(choice)); setOffset(0);
      }}>
        {pools.map((name, i) => (i !== 4 || me?.can_mark || filter === 4) && <option key={i} value={i}>{name}</option>)}
      </Dropdown>
      <button aria-label="Refresh sync queue" onClick={refresh}><RefreshCw size={15} /></button>
    </div>
    {acting ? <p>Switch back to your own account to manage claims.</p> : !signed ?
      <p>Sign in to Lyssna to claim songs for 24 hours.</p> : me && <details>
        <summary>My claims ({me.claims.length}{me.claim_limit >= 0 && `/${me.claim_limit}`})</summary>
        {me.claims.map(claim => <div key={claim.id} className="whats-new-controls">
          <span>{claim.title} until {new Date(claim.expires_at).toLocaleString()}</span>{release(claim)}
        </div>)}
      </details>}
    {(error || loadError) && <p role="alert">{error || loadError}</p>}
    {!data && !loadError && <p role="status">Loading queue...</p>}
    {page?.items.map(item => <article key={item.key} className="review-section">
      <strong>{item.title}</strong>
      <span>{item.artists.join(", ")}</span>
      <span className="review-meta">{item.requests ? `${item.requests} requests, ` : ""}{item.listeners} listeners</span>
      {item.reserved && <span>Reserved. {item.reserved.reason}</span>}
      {item.submission && <span>{item.submission.status === "pending" ? "In review" : "Changes requested"}</span>}
      {item.claim && <span>Claimed by @{item.claim.user.username} until {new Date(item.claim.expires_at).toLocaleString()}</span>}
      <div className="review-buttons">
        {item.spotify_id && /^[a-zA-Z0-9]{22}$/.test(item.spotify_id) && <button
          onClick={() => void onPlay("spotify:track:" + item.spotify_id).catch(() => setError("Could not play this track."))}>
          <Play size={13} /> Play</button>}
        {!acting && me && (item.claim ? item.claim.user.id === me.id && release(item.claim)
          : !item.reserved && !item.submission && <button disabled={busy || (me.claim_limit >= 0 && me.claims.length >= me.claim_limit)}
            onClick={() => void change("claims", undefined, { isrc: item.key })}>Claim for 24h</button>)}
        {!acting && pool === 3 && me?.can_mark && <button disabled={busy}
          onClick={() => void change("high-quality/" + encodeURIComponent(item.key), item.high_quality ? "DELETE" : "PUT")}>
          {item.high_quality ? "Remove mark" : "Mark high quality"}</button>}
      </div>
    </article>)}
    {data && !page?.items.length && <p>No songs on this page.</p>}
    <div className="whats-new-controls">
      <button disabled={!offset} onClick={() => setOffset(offset - pageSize)}>Previous</button>
      {page && !!page.items.length && <span>{offset + 1}-{offset + page.items.length} of {page.total}</span>}
      <button disabled={!page || offset + pageSize >= page.total} onClick={() => setOffset(offset + pageSize)}>Next</button>
    </div>
  </section>;
}
