import { useEffect, useRef, useState } from "react";
import { ListMusic, RefreshCw } from "lucide-react";
import { Dropdown } from "./dropdown";
import { FeedbackNotice, type Feedback } from "./feedback-notice";
import { spicetify, spotikit, type Host } from "./host";
import { cachedLyssnaProfile, lyssnaAccountRequest, lyssnaSessionIdentity } from "./lyssna-account";
import { SettingRow, Toggle } from "./lyssna/setting-row";
import { drawSubmissionCover, submissionCover } from "./submission-cover";

const orders = {
  newest: "Newest approved", oldest: "Oldest approved", share: "Largest contribution",
  title: "Song title", artist: "Artist", plays: "Most Lyssna plays",
};
type Preferences = { order: keyof typeof orders; includeMinor: boolean; uri?: string; managed?: string[]; cover?: string };
type Contribution = {
  song_id: string; spotify_id?: string; title: string; artists: string[];
  share: number; original: boolean; plays: number; approved_at?: string;
};
type Row = { uri: string; uid: string };
type PlaylistPlatform = {
  RootlistAPI: { createPlaylist(name: string, position: { before: "start" }): Promise<string | null> };
  PlaylistAPI: {
    getContents(uri: string, options: { offset: number; limit: number }): Promise<{ items: Row[]; totalLength: number }>;
    add(uri: string, tracks: string[], position: { before: "start" } | { after: "end" }, options: { silent: boolean }): Promise<void>;
    remove(uri: string, rows: Row[]): Promise<void>;
    uploadImage(file: File): Promise<string>;
    updateDetails(uri: string, details: { imageUploadToken: string }): Promise<void>;
  };
};

const validPlaylist = /^spotify:playlist:[a-zA-Z0-9]{22}$/;
const running = new Map<string, Promise<Feedback>>();
function read(key: string): Preferences {
  const defaults: Preferences = { order: "newest", includeMinor: false };
  const raw = localStorage.getItem(key);
  if (!raw) return defaults;
  const data = JSON.parse(raw) as Preferences;
  if ((data.uri && !validPlaylist.test(data.uri)) || !Object.hasOwn(orders, data.order))
    throw new Error("Invalid saved playlist settings.");
  return { ...defaults, ...data };
}

async function contributions(account: string, prefs: Preferences) {
  const songs: Contribution[] = [];
  const seen = new Set<string>();
  for (;;) {
    const path = `/v1/users/${encodeURIComponent(account)}/contributions?limit=200&offset=${songs.length}`;
    const response = await lyssnaAccountRequest(path, undefined, undefined, account);
    if (!response?.ok) throw new Error("Couldn't load your Lyssna contributions. Try again later.");
    const page: Contribution[] = await response.json();
    if (!Array.isArray(page)) throw new Error("Invalid Lyssna contribution list.");
    for (const song of page) {
      if (!song.song_id || seen.has(song.song_id) || !Number.isFinite(song.share))
        throw new Error("Contribution list changed while loading. Refresh again.");
      seen.add(song.song_id);
      songs.push(song);
    }
    if (page.length < 200) break;
  }
  const compare = (a: Contribution, b: Contribution) => {
    switch (prefs.order) {
      case "artist": return a.artists.join(", ").localeCompare(b.artists.join(", "));
      case "title": return 0;
      case "share": return b.share - a.share;
      case "plays": return b.plays - a.plays;
      default:
        if (!a.approved_at || !b.approved_at) return Number(!a.approved_at) - Number(!b.approved_at);
        return (Date.parse(a.approved_at) - Date.parse(b.approved_at)) * (prefs.order === "oldest" ? 1 : -1);
    }
  };
  const eligible = songs.filter(song => prefs.includeMinor || song.original || song.share >= 10);
  eligible.sort((a, b) => compare(a, b) || a.title.localeCompare(b.title) || a.song_id.localeCompare(b.song_id));
  const linked = eligible.filter(song => /^[a-zA-Z0-9]{22}$/.test(song.spotify_id ?? ""));
  const tracks = [...new Set(linked.map(song => `spotify:track:${song.spotify_id}`))];
  return { tracks, missing: eligible.length - linked.length, excluded: songs.length - eligible.length };
}

async function playlistRows(api: PlaylistPlatform["PlaylistAPI"], uri: string) {
  const rows: Row[] = [];
  for (;;) {
    const page = await api.getContents(uri, { offset: rows.length, limit: 200 });
    if (!Number.isInteger(page.totalLength) || !page.items || (!page.items.length && rows.length < page.totalLength))
      throw new Error("Spotify couldn't read the entire playlist. Try refreshing again.");
    if (page.items.some(row => !row?.uri)) throw new Error("Spotify returned incomplete playlist items. Refresh again.");
    rows.push(...page.items);
    if (rows.length >= page.totalLength) return rows;
  }
}

async function sync(host: Host, account: string, spotify: string, key: string, username: string): Promise<Feedback> {
  const session = lyssnaSessionIdentity();
  const guard = () => {
    if (!session || session !== lyssnaSessionIdentity() || cachedLyssnaProfile()?.id !== account ||
        host.spotifyUsername() !== spotify) throw new Error("Account changed. Reopen Account settings.");
  };
  guard();
  const prefs = read(key);
  const { tracks, missing, excluded } = await contributions(account, prefs);
  const details = (excluded ? ` ${excluded} small contributions excluded.` : "") +
    (missing ? ` ${missing} without Spotify links skipped.` : "");
  if (!tracks.length) return { tone: "warning", message: "No matching tracks. No changes made." + details };
  const platform = (spotikit()?.Platform ?? spicetify()?.Platform) as unknown as PlaylistPlatform | undefined;
  const api = platform?.PlaylistAPI;
  if (!api?.getContents || !api.add || !api.remove || !platform?.RootlistAPI?.createPlaylist)
    throw new Error("Spotify playlist controls are unavailable. Reload Spotify.");
  guard();
  const managed = new Set([...(prefs.managed ?? []), ...tracks]);
  // Reserve storage for the link before asking Spotify to create anything.
  if (!prefs.uri) localStorage.setItem(key, JSON.stringify({ ...prefs, managed: tracks }));
  const uri = prefs.uri ?? await platform.RootlistAPI.createPlaylist("My Lyssna Submissions", { before: "start" });
  if (!uri || !validPlaylist.test(uri)) throw new Error("Spotify couldn't create the playlist.");
  // Save before the first write so an interrupted refresh resumes on the same playlist.
  localStorage.setItem(key, JSON.stringify({ ...prefs, uri, managed: [...managed] }));
  const existing = prefs.uri ? (await playlistRows(api, uri)).filter(row => managed.has(row.uri)) : [];
  if (existing.some(row => !row.uid)) throw new Error("Spotify didn't provide playlist row IDs. Refresh again.");
  // Keep the matching end. New approvals normally require just one prepend or append.
  let prefix = 0, suffix = 0;
  const limit = Math.min(tracks.length, existing.length);
  while (prefix < limit && existing[prefix].uri === tracks[prefix]) prefix++;
  while (suffix < limit && existing.at(-1 - suffix)!.uri === tracks.at(-1 - suffix)) suffix++;
  const prepend = suffix > prefix;
  const add = prepend ? tracks.slice(0, tracks.length - suffix) : tracks.slice(prefix);
  const remove = prepend ? existing.slice(0, existing.length - suffix) : existing.slice(prefix);
  // Add first, then remove only the old row IDs. Unrelated manual additions stay intact.
  for (let i = 0; i < add.length; i += 100) {
    guard();
    const batch = prepend ? add.slice(Math.max(0, add.length - i - 100), add.length - i) : add.slice(i, i + 100);
    await api.add(uri, batch, prepend ? { before: "start" } : { after: "end" }, { silent: true });
  }
  if (remove.length && add.length) {
    const stale = new Set(remove.map(row => row.uid));
    const replacement = (await playlistRows(api, uri)).filter(row => managed.has(row.uri) && !stale.has(row.uid));
    if (replacement.length !== tracks.length || replacement.some((row, i) => row.uri !== tracks[i]))
      throw new Error("Spotify hasn't confirmed the new tracks. Old tracks kept. Refresh to retry.");
  }
  for (let i = 0; i < remove.length; i += 100) {
    guard();
    await api.remove(uri, remove.slice(i, i + 100));
  }
  guard();
  const final = (await playlistRows(api, uri)).filter(row => managed.has(row.uri));
  if (final.length !== tracks.length || final.some((row, i) => row.uri !== tracks[i]))
    throw new Error("Spotify hasn't confirmed the new order. Refresh again to finish syncing.");
  localStorage.setItem(key, JSON.stringify({ ...prefs, uri, managed: tracks }));
  const cover = JSON.stringify([username, prefs.order, prefs.includeMinor]);
  if (cover !== prefs.cover) {
    try {
      const file = await submissionCover(username, orders[prefs.order], prefs.includeMinor);
      guard();
      const imageUploadToken = await api.uploadImage(file);
      guard();
      if (!imageUploadToken) throw new Error("Missing cover upload token.");
      await api.updateDetails(uri, { imageUploadToken });
      localStorage.setItem(key, JSON.stringify({ ...prefs, uri, managed: tracks, cover }));
    } catch {
      return { tone: "warning", message: `${tracks.length} tracks synced. Cover update failed. Refresh to retry.` + details };
    }
  }
  return { tone: "success", message: `${tracks.length} tracks synced.` + details };
}

export function SubmissionPlaylist({ host, account, spotify, username }: {
  host: Host; account: string; spotify: string; username: string;
}) {
  const key = `lyssna.submission-playlist.${account}.${encodeURIComponent(spotify)}`;
  const [prefs, setPrefs] = useState(() => {
    try { return read(key); } catch { return undefined; }
  });
  const [feedback, setFeedback] = useState<Feedback>();
  const [task, setTask] = useState(() => running.get(key));
  const [forget, setForget] = useState(false);
  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (preview.current && prefs) drawSubmissionCover(preview.current, username, orders[prefs.order], prefs.includeMinor);
  }, [username, prefs]);
  useEffect(() => {
    if (!task) return;
    let live = true;
    void task.then(result => {
      if (!live) return;
      try { setPrefs(read(key)); } catch { setPrefs(undefined); }
      setFeedback(result);
      setTask(undefined);
    });
    return () => { live = false; };
  }, [key, task]);
  if (!prefs) return <FeedbackNotice tone="error">Couldn't read the saved Lyssna playlist. Check Spotify's local storage.</FeedbackNotice>;

  function save(next: Preferences) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setPrefs(next);
      setFeedback(undefined);
      setForget(false);
    } catch {
      setFeedback({ tone: "error", message: "Couldn't save your playlist settings." });
    }
  }
  function refresh() {
    if (running.has(key)) return;
    setFeedback(undefined);
    setForget(false);
    const job = sync(host, account, spotify, key, username).catch((error): Feedback => ({
      tone: "error", message: error instanceof Error ? error.message : "Couldn't update the playlist. Try refreshing again.",
    })).finally(() => running.delete(key));
    running.set(key, job);
    setTask(job);
  }
  const uri = prefs.uri;
  return <>
    <SettingRow settingId="submission-playlist" label="My Lyssna Submissions"
      help="Build a Spotify playlist from approved contributions. Refresh updates the same playlist on this device. Your cover is drawn locally and uploaded to Spotify.">
      <canvas ref={preview} width={256} height={256} aria-label="Playlist cover preview"
        style={{ width: 104, height: 104, borderRadius: 6, flexShrink: 0 }} />
    </SettingRow>
    <SettingRow settingId="submission-playlist-order" label="Playlist order">
      <Dropdown className="settings-select" aria-label="Playlist order" disabled={!!task} value={prefs.order}
        onChange={order => save({ ...prefs, order: order as Preferences["order"] })}>
        {Object.entries(orders).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Dropdown>
    </SettingRow>
    <SettingRow settingId="submission-playlist-minor" label="Include minor contributions"
      help="Include songs where your share is below 10%. Your original submissions always qualify.">
      <Toggle label="Include minor contributions" disabled={!!task} checked={prefs.includeMinor}
        onChange={includeMinor => save({ ...prefs, includeMinor })} />
    </SettingRow>
    <SettingRow label="Spotify playlist" help={uri ? "Refresh to apply changes to tracks and artwork." : "Create your playlist with the options above."}>
      <div className="settings-actions lyssna-account-actions">
        {uri && <button type="button" className="pill outline" onClick={() => host.navigate(`/playlist/${uri.split(":")[2]}`)}>Open playlist</button>}
        <button type="button" className="pill outline" disabled={!!task} aria-busy={!!task} onClick={refresh}>
          {uri ? <RefreshCw size={14} /> : <ListMusic size={14} />}
          {task ? "Syncing..." : uri ? "Refresh" : "Create playlist"}
        </button>
      </div>
    </SettingRow>
    {feedback && <FeedbackNotice tone={feedback.tone} onDismiss={() => setFeedback(undefined)}>{feedback.message}</FeedbackNotice>}
    {uri && <SettingRow label="Playlist link" help="Forget the link if you deleted the playlist or want to start over. This keeps the playlist in Spotify.">
      <div className="settings-actions">
        {forget && <button type="button" className="pill outline" onClick={() => setForget(false)}>Cancel</button>}
        <button type="button" className="pill outline" disabled={!!task}
          onClick={() => forget ? save({ order: prefs.order, includeMinor: prefs.includeMinor }) : setForget(true)}>
          {forget ? "Confirm unlink" : "Unlink"}
        </button>
      </div>
    </SettingRow>}
  </>;
}
