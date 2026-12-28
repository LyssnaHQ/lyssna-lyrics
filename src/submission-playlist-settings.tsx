import { useEffect, useState } from "react";
import { ListMusic, RefreshCw } from "lucide-react";
import { orders } from "./contribution-order";
import { Dropdown } from "./dropdown";
import { FeedbackNotice, type Feedback } from "./feedback-notice";
import type { Host } from "./host";
import { listen } from "./listen";
import { removeLocal, writeLocalJson } from "./local-storage";
import { SettingRow } from "./lyssna/setting-row";
import { Toggle } from "./lyssna/toggle";
import { minimumShare, withReviews } from "./submission-history";
import { ownedPlaylists } from "./submission-library";
import { playlistTitles as kinds } from "./submission-cover";
import {
  playlistChanges, playlistJob, playlistKey, readPlaylist, refreshPlaylist,
  schedules, submissionOrders, submissionPlaylistName, type Kind, type Preferences,
} from "./submission-playlist";

const descriptions: Record<Kind, string> = {
  submissions: `Your originals and edits with at least ${minimumShare("submissions")}% credit by default.`,
  contributions: "Your credited edits to other people's songs.",
  reviewed: "Other people's syncs you approved, excluding self-approvals.",
  combined: "Your credited edits and other people's syncs you approved.",
};

// Stable option lists let Dropdown retain its filtered choices as sync progresses.
const allKinds = Object.entries(kinds);
const publicKinds = allKinds.filter(([id]) => !withReviews(id as Kind));
const allOrders = Object.entries(orders);
const reviewOrders = allOrders.filter(([id]) => ["newest", "oldest", "title"].includes(id));
const originalOrders = Object.entries(submissionOrders);
const forReviews = (label: string) => schedules.map(option => option[0] === "upload"
  ? [option[0], label] as const : option);
const onApproval = forReviews("On approval");
const onEither = forReviews("On upload or approval");

type PlaylistProps = {
  setFeedback: (feedback?: Feedback) => void;
  host: Host; account: string; spotify: string; username: string;
};

export function SubmissionPlaylist({ reviewer, ...props }: PlaylistProps & { reviewer: boolean }) {
  const [selected, setSelected] = useState<Kind>("submissions");
  const kind = !reviewer && withReviews(selected) ? "submissions" : selected;
  return <>
    <SettingRow settingId="submission-playlist-kind" label="Playlist type"
      help={descriptions[kind] + " Order, filters and refresh schedules apply on this device."}>
      <Dropdown className="settings-select" aria-label="Playlist type" value={kind}
        onChange={value => { props.setFeedback(undefined); setSelected(value as Kind); }}
        options={reviewer ? allKinds : publicKinds} />
    </SettingRow>
    <PlaylistControls kind={kind} {...props} key={kind} />
  </>;
}

function PlaylistControls({ host, account, spotify, username, setFeedback, kind }: PlaylistProps & { kind: Kind }) {
  const key = playlistKey(account, spotify, kind);
  const [prefs, setPrefs] = useState(() => {
    try { return readPlaylist(key); } catch { return undefined; }
  });
  const [task, setTask] = useState(() => playlistJob(key));
  const [forget, setForget] = useState(false);
  const [link, setLink] = useState("");
  const [matches, setMatches] = useState<string[] | null>();
  const [retry, setRetry] = useState(0);
  const name = submissionPlaylistName(username, kind);
  const uri = prefs?.uri;
  useEffect(() => {
    setMatches(undefined);
    if (uri) setLink("");
    if (uri || task) return;
    let live = true;
    void ownedPlaylists(spotify, [name]).then(
      ([found]) => { if (live) setMatches(found); },
      () => { if (live) setMatches(null); },
    );
    return () => { live = false; };
  }, [name, spotify, uri, task, retry]);
  useEffect(() => {
    const linked = () => {
      try { setPrefs(readPlaylist(key)); } catch { setPrefs(undefined); }
    };
    return listen(playlistChanges, "linked", linked);
  }, [key]);
  useEffect(() => {
    const started = () => {
      const job = playlistJob(key);
      if (job) {
        setFeedback(undefined);
        setForget(false);
        setTask(job);
      }
    };
    const stop = listen(playlistChanges, "start", started);
    started();
    return stop;
  }, [key, setFeedback]);
  useEffect(() => {
    if (!task) return;
    let live = true;
    void task.then(result => {
      if (!live) return;
      try { setPrefs(readPlaylist(key)); } catch { setPrefs(undefined); }
      setFeedback(result);
      setTask(undefined);
    });
    return () => { live = false; };
  }, [key, task, setFeedback]);
  if (!prefs) return <FeedbackNotice tone="error">Couldn't read the saved Lyssna playlist. Check Spotify's local storage.</FeedbackNotice>;

  function save(next: Preferences) {
    try {
      if (playlistJob(key)) return;
      if (!next.uri) removeLocal(key + ".upload");
      writeLocalJson(key, next);
      setPrefs(next);
      setFeedback(undefined);
      setForget(false);
      if (kind === "submissions" && next.uri && next.schedule !== "manual" && next.includeMinor !== prefs?.includeMinor)
        void refreshPlaylist(host, account, spotify, username, kind);
      playlistChanges.dispatchEvent(new Event("schedule"));
    } catch {
      setFeedback({ tone: "error", message: "Couldn't save your playlist settings." });
    }
  }
  const playlistId = uri?.split(":")[2];
  const match = matches?.length === 1 ? matches[0] : undefined;
  const entered = link.trim();
  const target = uri ? undefined : entered || match;
  const help = uri && kind === "submissions" ? "Refresh to use the Spotify releases linked to your submissions and update the artwork." :
    uri ? "Refresh to update tracks and artwork." :
    task ? "Syncing your playlist..." :
    entered ? "Link a playlist you own. Sync updates its tracks and artwork." :
    matches === undefined ? "Checking your Spotify library..." :
    matches === null ? "Couldn't check your library. Retry or paste a playlist URL or ID." :
    match ? "Found a matching playlist in your library. Link it to sync tracks and artwork on this device." :
    matches.length ? "Several playlists match. Paste the URL or ID of the one you want to sync." :
    "Create a playlist or paste the URL or ID of one you already own to sync its tracks and artwork.";
  return <>
    <SettingRow settingId="submission-playlist-order" label="Playlist order">
      <Dropdown className="settings-select" aria-label="Playlist order" value={prefs.order} disabled={!!task}
        onChange={order => save({ ...prefs, order: order as Preferences["order"] })}
        options={kind === "submissions" ? originalOrders : withReviews(kind) ? reviewOrders : allOrders} />
    </SettingRow>
    {kind !== "reviewed" && <SettingRow settingId="submission-playlist-minor" label="Include minor contributions"
      help={kind === "submissions" ? `Include songs below ${minimumShare(kind)}% credit and pending submissions without credit yet.` :
        `Include edits where your share is below ${minimumShare(kind)}%.`}>
      <Toggle label="Include minor contributions" disabled={!!task} checked={prefs.includeMinor}
        onChange={includeMinor => save({ ...prefs, includeMinor })} />
    </SettingRow>}
    <SettingRow settingId="submission-playlist-schedule" label="Automatic refresh"
      help={prefs.schedule === "upload" && kind === "reviewed" ? "Refresh when you approve another person's sync in Spotify." :
        prefs.schedule === "upload" && kind === "submissions" ? "Refresh on startup, on upload and after review." :
        prefs.schedule === "upload" ? "Refresh after uploads and approvals. Pending songs appear once approved." :
        prefs.schedule === "manual" ? "Only refresh when you click Refresh." : "Missed refreshes run once when Spotify reopens."}>
      <Dropdown className="settings-select" aria-label="Automatic refresh" value={prefs.schedule} disabled={!!task}
        onChange={schedule => save({ ...prefs, schedule: schedule as Preferences["schedule"], lastRun: Date.now() })}
        options={kind === "reviewed" ? onApproval : kind === "combined" ? onEither : schedules} />
    </SettingRow>
    <SettingRow settingId="submission-playlist" label={name} stacked={!uri} help={help}
      keywords="playlist link existing Spotify URL ID sync device">
      <div className={uri ? "settings-actions lyssna-account-actions" : "lyssna-account-form"}>
        {!uri && <input type="text" aria-label="Spotify playlist URL or ID" autoComplete="off" spellCheck={false}
          disabled={!!task} value={link} placeholder={match?.split(":")[2] ?? "Spotify playlist URL or ID"}
          onChange={event => setLink(event.target.value)} />}
        {match && !entered && <button type="button" className="pill outline"
          onClick={() => host.navigate("/playlist/" + match.split(":")[2])}>Open playlist</button>}
        {!uri && !target && matches === null ?
          <button type="button" className="pill outline" onClick={() => setRetry(value => value + 1)}>Retry</button> :
        <button type="button" className="pill outline" disabled={!!task || (!uri && !target && matches?.length !== 0)}
          aria-busy={!!task} onClick={() => void refreshPlaylist(host, account, spotify, username, kind, target)}>
          {uri ? <RefreshCw size={14} className={task ? "playlist-refreshing" : undefined} /> : <ListMusic size={14} />}
          {task ? "Syncing..." : uri ? "Refresh" : target || matches?.length ? "Link & sync" : matches ? "Create playlist" : "Checking..."}
        </button>}
      </div>
    </SettingRow>
    {playlistId && <SettingRow label="Playlist link"
      labelAction={<span className="setting-badge playlist-id" title="Spotify playlist ID">{playlistId}</span>}
      help="Unlink to start over. The playlist stays in Spotify.">
      <div className="settings-actions lyssna-account-actions">
        {!forget && <button type="button" className="pill outline" onClick={() => host.navigate(`/playlist/${playlistId}`)}>Open playlist</button>}
        {forget && <button type="button" className="pill outline" onClick={() => setForget(false)}>Cancel</button>}
        <button type="button" className="pill outline" disabled={!!task}
          onClick={() => forget ? save({ order: prefs.order, includeMinor: prefs.includeMinor, schedule: prefs.schedule }) : setForget(true)}>
          {forget ? "Confirm unlink" : "Unlink"}
        </button>
      </div>
    </SettingRow>}
  </>;
}
