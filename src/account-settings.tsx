import { ignoreFailure } from "./ignore-failure";
import { catalogueId } from "./spotify-song";
import { useEffect, useState } from "react";
import { ExternalLink, ListMusic, LogOut, Shield, UserRound } from "lucide-react";
import { FeedbackNotice, type Feedback, type ReportFeedback } from "./feedback-notice";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, lyssnaNeedsStaffAccess, lyssnaSignOut, readLyssnaProfile, subscribeLyssnaAccount, type LyssnaProfile } from "./lyssna-account";
import { canReview } from "./creator/review-api";
import { ActAsSettings } from "./lyssna-act-as-settings";
import { LyssnaSignIn } from "./lyssna-sign-in";
import { WinterGimmickSetting } from "./gimmick-settings";
import { SettingRow, SettingsSection } from "./lyssna/setting-row";
import { Toggle } from "./lyssna/toggle";
import { setCloudSettings, syncNow, useCloudSettings } from "./cloud-settings";
import { readActAs } from "./lyssna-act-as";
import { submissionPlaylistName } from "./submission-playlist";
import { SubmissionPlaylist } from "./submission-playlist-settings";
import type { Host, Track } from "./host";

async function accountPages<T>(path: string) {
  const items: T[] = [];
  for (;;) {
    const response = await lyssnaAccountRequest(`${path}?limit=50&offset=${items.length}`);
    if (!response?.ok) throw new Error("Couldn’t load Lyssna catalogue records.");
    const page: unknown = await response.json();
    if (!Array.isArray(page)) throw new Error("Lyssna returned an invalid catalogue page.");
    items.push(...page);
    if (page.length < 50) return items;
  }
}

function IsrcBackfill({ host, setStatus }: { host: Host; setStatus: ReportFeedback }) {
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  return <>
    {confirming && <button type="button" className="pill outline" onClick={() => { setConfirming(false); setStatus(""); }}>Cancel</button>}
    <button type="button" className="pill outline" disabled={working}
      title="Find ISRCs for Lyssna songs that only have a Spotify link" onClick={async () => {
      if (!confirming) {
        setConfirming(true);
        setStatus("Add missing ISRC links across the Lyssna catalogue?");
        return;
      }
      setConfirming(false);
      setWorking(true);
      setStatus("Loading the Lyssna catalogue…");
      let added = 0, conflicts = 0, failed = 0;
      try {
        const users = await accountPages<{ id: string }>("/v1/users");
        const songs = new Set<string>();
        for (const user of users) {
          for (const song of await accountPages<{ song_id: string }>(`/v1/users/${encodeURIComponent(user.id)}/contributions`))
            songs.add(song.song_id);
        }
        let visited = 0;
        for (const id of songs) {
          setStatus(`Checking song ${++visited} of ${songs.size}…`);
          const path = `/v1/songs/${encodeURIComponent(id)}`;
          const response = await lyssnaAccountRequest(path).catch(ignoreFailure);
          if (!response?.ok) { failed++; continue; }
          const song = await response.json() as { links?: { platform: string; external_id: string }[] };
          if (song.links?.some(link => link.platform === "isrc")) continue;
          const spotify = song.links?.find(link => link.platform === "spotify");
          if (!spotify || !catalogueId.test(spotify.external_id)) continue;
          const isrc = await host.lookupIsrc(spotify.external_id).catch(ignoreFailure);
          if (!isrc) continue;
          const linked = await lyssnaAccountRequest(`${path}/links`, { platform: "isrc", external_id: isrc }).catch(ignoreFailure);
          if (linked?.ok) added++;
          else if (linked?.status === 409) conflicts++;
          else failed++;
        }
        setStatus(`Added ${added} links across ${songs.size} songs. ${conflicts} conflicts and ${failed} failures.`,
          conflicts || failed ? "warning" : "success");
      } catch (error) {
        setStatus(`Added ${added} links. ${error instanceof Error ? error.message : "Backfill stopped."}`, "error");
      } finally { setWorking(false); }
    }}>{working ? "Adding links…" : confirming ? "Confirm backfill" : "Add ISRC links"}</button>
  </>;
}

type AccountDetails = { signedIn: boolean; profile?: LyssnaProfile | null; profileError?: string };

export function useSettingsAccount(visible: boolean) {
  const [details, setDetails] = useState<AccountDetails>(() => ({ signedIn: hasLyssnaSession(), profile: cachedLyssnaProfile() }));
  useEffect(() => {
    let generation = 0;
    function refresh() {
      const current = ++generation;
      const signedIn = hasLyssnaSession();
      const profile = cachedLyssnaProfile();
      setDetails({ signedIn, profile });
      if (!signedIn) return;
      void readLyssnaProfile().then(() => {
        if (current !== generation) return;
        setDetails({ signedIn: hasLyssnaSession(), profile: cachedLyssnaProfile() ?? null });
      }, error => {
        if (current !== generation) return;
        setDetails({ signedIn: hasLyssnaSession(), profile: cachedLyssnaProfile() ?? null,
          profileError: error instanceof Error ? error.message : "Couldn’t load your Lyssna account." });
      });
    }
    const unsubscribe = subscribeLyssnaAccount(refresh);
    if (visible || !cachedLyssnaProfile()) refresh();
    return () => { generation++; unsubscribe(); };
  }, [visible]);
  return details;
}

export function AccountSettings({ ready, host, track, signedIn, profile, profileError, consumeSignInRequest, playlistNotice }: AccountDetails & {
  playlistNotice: (feedback?: Feedback) => void;
  ready: boolean; host: Host; track?: Track; consumeSignInRequest?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isrcStatus, setIsrcStatus] = useState<Feedback>();

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await task(); }
    catch (why) {
      setError(why instanceof Error && why.name === "Error" ? why.message : "Couldn’t contact Lyssna. Try again.");
    } finally { setBusy(false); }
  }

  const account = signedIn ? profile : undefined;
  const sync = useCloudSettings();
  const enabled = !!account?.id && sync.account === account.id;
  const choose = enabled ? sync.choose : undefined;
  const spotify = host.spotifyUsername();
  const role = account?.role;
  const admin = role === "admin";
  const moderate = admin || role === "moderator";
  const connectStaff = canReview(role) && lyssnaNeedsStaffAccess(moderate);
  const details = account && [
    role && role !== "user" && `${role[0].toUpperCase()}${role.slice(1)}`,
    account.tier,
    account.reputation !== undefined && `${account.reputation} reputation`,
    account.emailVerified === false && "confirm your email on lyssna.org to submit lyrics",
  ].filter(Boolean).join(" · ");
  const help = signedIn ? (account ? details || "Signed in to Lyssna."
    : profile === null ? "Signed in. Couldn’t load account details." : "Checking…")
    : ready ? "Connect your Lyssna account to Spotify." : "Sign-in is awaiting setup on Lyssna.org.";
  return <>
    <SettingsSection category="Settings" title="Account" icon={UserRound}>
      <SettingRow label={account ? `Lyssna Account · ${account.username}` : "Lyssna account"} help={help}
        keywords="lyssna account profile login sign in sign out reputation tier email staff reviewer moderator">
        {signedIn ? <div className="settings-actions lyssna-account-actions">
          {account && <a className="pill outline" href={`https://lyssna.org/u/${encodeURIComponent(account.username)}`}
            target="_blank" rel="noopener noreferrer">Profile <ExternalLink size={13} /></a>}
          {account?.id && connectStaff && <LyssnaSignIn reconnect={{ id: account.id, moderate }} />}
          <button type="button" className="pill outline" disabled={busy}
            onClick={() => void run(lyssnaSignOut)}><LogOut size={14} /> Sign out</button>
        </div> : ready && <LyssnaSignIn consumeSignInRequest={consumeSignInRequest} />}
      </SettingRow>
      {account?.id && <SettingRow settingId="cloud-settings" label="Sync settings" keywords="cloud sync preferences creator devices"
        stacked={!!choose}
        help={choose ? <span role="status">{sync.message} Use the cloud copy to replace synced preferences on this device, or replace the cloud copy for all connected devices. Device-only settings stay local.</span>
          : enabled && sync.needsAccess ? sync.message : enabled
          ? "Sync lyrics and Creator preferences across devices. Reopen Creator to load changes. " + sync.message
          : "Sync lyrics and Creator preferences across devices. If cloud settings exist, you can choose which copy to keep. Drafts stay local."}>
        {choose ? <div className="settings-actions lyssna-account-actions" role="group" aria-label="Choose which settings to keep">
          <button type="button" className="pill outline" onClick={() => choose("cloud")}>Use cloud settings</button>
          <button type="button" className="pill outline" onClick={() => choose("device")}>Replace cloud with this device</button>
          <button type="button" className="pill outline" onClick={() => void run(async () => setCloudSettings(account.id!, false))}>Cancel</button>
        </div> : <div className="settings-actions lyssna-account-actions">
          {enabled && (sync.needsAccess
            ? <LyssnaSignIn key={account.id} reconnect={{ id: account.id, sync: true }} />
            : <button type="button" className="pill outline" disabled={sync.busy || !!readActAs()}
                onClick={syncNow}>Sync now</button>)}
          <Toggle label="Sync settings" checked={enabled} disabled={!!readActAs()}
            onChange={on => void run(async () => setCloudSettings(account.id!, on))} />
        </div>}
      </SettingRow>}
      {error && <FeedbackNotice tone="error">{error}</FeedbackNotice>}
      {signedIn && profileError && <FeedbackNotice tone="error">{profileError}</FeedbackNotice>}
    </SettingsSection>
    {admin && <SettingsSection category="Account" title="Admin" icon={Shield}>
      {!connectStaff && <SettingRow label="Catalogue" help="Find missing ISRCs for songs with Spotify links.">
        <div className="settings-actions lyssna-account-actions">
          <IsrcBackfill key={account?.username} host={host}
            setStatus={(message, tone = "info") => setIsrcStatus(message ? { message, tone } : undefined)} />
        </div>
      </SettingRow>}
      {isrcStatus && <FeedbackNotice tone={isrcStatus.tone}>{isrcStatus.message}</FeedbackNotice>}
      <ActAsSettings />
      {account?.id && <WinterGimmickSetting key={`${account.id}:${track?.id ?? ""}`} host={host} track={track} accountId={account.id} />}
    </SettingsSection>}
    {account?.id && <SettingsSection category="Account" title="Playlist" icon={ListMusic}>
      {spotify
        ? <SubmissionPlaylist key={`${account.id}:${spotify}`} host={host} account={account.id} username={account.username} spotify={spotify} reviewer={canReview(role)} setFeedback={playlistNotice} />
        : <SettingRow label={submissionPlaylistName(account.username)} help="Spotify account unavailable. Reload Spotify to manage your playlist." />}
    </SettingsSection>}
  </>;
}
