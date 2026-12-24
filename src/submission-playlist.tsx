import { useEffect, useState } from "react";
import { ListMusic, RefreshCw } from "lucide-react";
import { logDiagnostic } from "./diagnostics";
import { Dropdown } from "./dropdown";
import { FeedbackNotice, type Feedback } from "./feedback-notice";
import { spicetify, spotikit, type Host } from "./host";
import { cachedLyssnaProfile, lyssnaAccountRequest, lyssnaSessionIdentity, subscribeLyssnaAccount } from "./lyssna-account";
import { readActAs, subscribeActAs } from "./lyssna-act-as";
import type { LyssnaNotifications } from "./lyssna-notifications";
import { submittedTrack, syncFeedbackChanged } from "./creator/submission-feedback";
import { playlistContentsChanged, playlistId as parsePlaylistId } from "./spotify-song";
import { SettingRow, Toggle } from "./lyssna/setting-row";
import { playlistTitles as kinds, submissionCover } from "./submission-cover";
import { canReview, reviewApproved, type ReviewLink, type ReviewSubmission } from "./creator/review-api";

type Kind = keyof typeof kinds;
const withReviews = (kind: Kind) => kind === "reviewed" || kind === "combined";
const minimumShare = (kind: Kind) => kind === "submissions" ? 30 : 10;
const descriptions: Record<Kind, string> = {
  submissions: `Your originals and edits with at least ${minimumShare("submissions")}% credit by default.`,
  contributions: "Your credited edits to other people's songs.",
  reviewed: "Other people's syncs you approved, excluding self-approvals.",
  combined: "Your credited edits and other people's syncs you approved.",
};

const orders = {
  newest: "Newest approved", oldest: "Oldest approved", share: "Largest contribution",
  title: "Song title", artist: "Artist", plays: "Most Lyssna plays",
};
const submissionOrders = { ...orders, newest: "Newest first", oldest: "Oldest first" };
const schedules = [
  ["upload", "On Upload"], ["6", "Every 6 hours"], ["12", "Every 12 hours"],
  ["24", "Every 24 hours"], ["72", "Every 3 days"], ["168", "Every 7 days"], ["manual", "Manual only"],
] as const;
type Preferences = {
  pendingTracks?: Record<string, string>;
  approvedTracks?: Record<string, { id: string; submittedAt: string }>;
  order: keyof typeof orders; includeMinor: boolean; uri?: string; managed?: string[]; cover?: string;
  reviewScheduleActive?: boolean; schedule: typeof schedules[number][0]; lastRun?: number; managedName?: string | null;
};
type Contribution = {
  song_id: string; spotify_id?: string; title: string; artists: string[];
  share: number; original: boolean; plays: number; approved_at?: string;
};
type Row = { uri: string; uid: string };
type LibraryItem = {
  uri: string; name: string; items?: LibraryItem[]; isOwnedBySelf?: boolean;
  owner?: { username?: string }; canAdd?: boolean; canRemove?: boolean;
};
type PlaylistPlatform = {
  RootlistAPI: {
    getContents?(): Promise<LibraryItem>;
    getRootContents?(): Promise<LibraryItem>;
    createPlaylist(name: string, position: { before: "start" }): Promise<string | null>;
  };
  PlaylistAPI: {
    getContents(uri: string, options: { offset: number; limit: number }): Promise<{ items: Row[]; totalLength: number }>;
    add(uri: string, tracks: string[], position: { before: "start" } | { after: "end" }, options: { silent: boolean }): Promise<void>;
    remove(uri: string, rows: Row[]): Promise<void>;
    uploadImage(file: File): Promise<string>;
    getMetadata(uri: string): Promise<LibraryItem>;
    updateDetails(uri: string, details: { imageUploadToken: string } | { name: string }): Promise<void>;
  };
};

export const submissionPlaylistName = (username: string, kind: Kind = "submissions") => `${username.replace(/^@/, "")}'s Lyssna ${kinds[kind]}`;
const validPlaylist = /^spotify:playlist:[a-zA-Z0-9]{22}$/;
const playlistPlatform = () => (spotikit()?.Platform ?? spicetify()?.Platform) as unknown as PlaylistPlatform | undefined;
const owned = (item: LibraryItem, spotify: string) => item.isOwnedBySelf ?? item.owner?.username === spotify;

const normalizeName = (text: string) => text.trim().replaceAll("\u2019", "'").toLowerCase();
async function ownedPlaylists(spotify: string, startup = false) {
  const root = playlistPlatform()?.RootlistAPI;
  const library = await (root?.getContents?.() ?? root?.getRootContents?.());
  if (!Array.isArray(library?.items)) throw new Error("Couldn't check your Spotify library. Try again or paste a playlist link.");
  if (startup && !library.items.length) throw new Error("Spotify library is empty or still loading.");
  const matches = new Map<string, Set<string>>();
  function visit(item: LibraryItem) {
    if (validPlaylist.test(item.uri) && owned(item, spotify) && item.name) {
      const name = normalizeName(item.name);
      const group = matches.get(name) ?? new Set<string>();
      group.add(item.uri);
      matches.set(name, group);
    }
    item.items?.forEach(visit);
  }
  library.items.forEach(visit);
  return (name: string) => [...(matches.get(normalizeName(name)) ?? [])];
}
const running = new Map<string, Promise<Feedback>>();
const changes = new EventTarget();
const playlistKey = (account: string, spotify: string, kind: Kind) =>
  `lyssna.${kind === "submissions" ? "submission" : kind}-playlist.${account}.${encodeURIComponent(spotify)}`;
function read(key: string): Preferences {
  const defaults: Preferences = { order: "newest", includeMinor: false, schedule: "upload" };
  const raw = localStorage.getItem(key);
  if (!raw) return defaults;
  const data = JSON.parse(raw) as Preferences;
  if ((data.uri && !validPlaylist.test(data.uri)) || !Object.hasOwn(orders, data.order) ||
      (data.schedule !== undefined && !schedules.some(([id]) => id === data.schedule)))
    throw new Error("Invalid saved playlist settings.");
  return { ...defaults, ...data, includeMinor: data.includeMinor === true };
}

const spotifyId = (links?: ReviewLink[]) => links?.find(link =>
  link.platform === "spotify" && /^[a-zA-Z0-9]{22}$/.test(link.external_id))?.external_id;

async function reviewedSongs(account: string, guard: () => void) {
  const songs = new Map<string, Contribution>();
  const seen = new Set<string>();
  // The staff list is ordered by submission date, not decision date.
  // Only collect this account's decisions, and never sync a partial history.
  for (let offset = 0; ; offset += 200) {
    guard();
    if (offset > 100_000) throw new Error("Review history exceeds the API limit. Playlist unchanged.");
    const response = await lyssnaAccountRequest(`/v1/submissions?status=approved&limit=200&offset=${offset}`, undefined, undefined, account, true);
    if (response?.status === 403) throw new Error("Connect staff access in Account to load reviews.");
    if (!response?.ok) throw new Error("Couldn't load review history. Try refreshing later.");
    const page: ReviewSubmission[] = await response.json();
    if (!Array.isArray(page)) throw new Error("Invalid review history.");
    for (const item of page) {
      if (!item.id || seen.has(item.id)) throw new Error("Review history changed while loading. Refresh again.");
      seen.add(item.id);
      if (item.status !== "approved" || item.decided_by !== account || item.submitter_id === account || item.instrumental) continue;
      const previous = songs.get(item.song_id);
      const date = item.decided_at ?? item.submitted_at;
      const id = spotifyId(item.proposed_links);
      if (previous?.approved_at && Date.parse(previous.approved_at) >= Date.parse(date)) {
        previous.spotify_id ??= id;
        continue;
      }
      songs.set(item.song_id, { song_id: item.song_id, title: item.song_title, approved_at: date,
        spotify_id: id ?? previous?.spotify_id, artists: [], original: false, plays: 0, share: 0 });
    }
    if (page.length < 200) break;
  }
  await resolveTracks(songs.values(), account, guard);
  return songs;
}

async function resolveTracks(songs: Iterable<Contribution>, account: string, guard: () => void) {
  for (const song of songs) {
    if (song.spotify_id) continue;
    guard();
    const response = await lyssnaAccountRequest(`/v1/songs/${encodeURIComponent(song.song_id)}`, undefined, undefined, account);
    if (response?.status === 404) continue;
    if (!response?.ok) throw new Error("Couldn't resolve playlist songs. Refresh again later.");
    song.spotify_id = spotifyId((await response.json()).links);
  }
}

async function mergeSubmittedSongs(account: string, prefs: Preferences, guard: () => void, songs: Contribution[],
  excludedTracks: Set<string>) {
  guard();
  const response = await lyssnaAccountRequest("/v1/me/submissions?limit=200", undefined, undefined, account);
  if (!response?.ok) throw new Error("Couldn't load your submissions. Playlist unchanged.");
  const rows: ReviewSubmission[] = await response.json();
  if (!Array.isArray(rows) || rows.some(row => !row.id || !row.song_id || row.submitter_id !== account))
    throw new Error("Invalid submission history. Playlist unchanged.");
  const history = new Map(rows.map(row => [row.id, row]));
  // Older servers cap the account list at 200 or ignore offset. Never let a
  // repeated page replace newer choices or keep the sync running forever.
  for (let offset = 200; rows.length === 200 && offset < 100_000; offset += 200) {
    guard();
    const more = await lyssnaAccountRequest(`/v1/me/submissions?limit=200&offset=${offset}`, undefined, undefined, account);
    if (more?.status === 400 || more?.status === 422) break;
    if (!more?.ok) throw new Error("Couldn't load older submissions. Playlist unchanged.");
    const page: ReviewSubmission[] = await more.json();
    if (!Array.isArray(page) || page.some(row => !row.id || !row.song_id || row.submitter_id !== account))
      throw new Error("Invalid submission history. Playlist unchanged.");
    const count = history.size;
    for (const row of page) if (!history.has(row.id)) history.set(row.id, row);
    if (page.length < 200 || count === history.size) break;
  }
  // Recheck previously linked submissions outside the available history.
  for (const [id, uri] of Object.entries(prefs.pendingTracks ?? {})) {
    let row = history.get(id);
    if (!row && rows.length >= 200) {
      guard();
      const detail = await lyssnaAccountRequest("/v1/submissions/" + encodeURIComponent(id), undefined, undefined, account);
      if (detail?.ok) {
        row = await detail.json() as ReviewSubmission;
        if (row.id !== id || row.submitter_id !== account) throw new Error("Invalid submission details.");
        history.set(id, row);
      } else if (detail?.status !== 404) throw new Error("Couldn't check an older submission. Playlist unchanged.");
    }
    if (row && ["rejected", "withdrawn", "replaced", "cancelled"].includes(row.status)) excludedTracks.add(uri);
  }
  const existing = new Map(songs.map(song => [song.song_id, song]));
  // Contributions identify the song, whose default Spotify link may be a
  // different release. Retain approved choices past the 200-row window.
  const approved = new Map(Object.entries(prefs.approvedTracks ?? {}));
  const newest = [...history.values()].filter(row => !row.instrumental)
    .sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at));
  for (const row of newest) {
    if (row.status !== "approved") continue;
    const id = submittedTrack(account, row) ?? spotifyId(row.proposed_links);
    const previous = approved.get(row.song_id);
    if (id && (!previous || Date.parse(previous.submittedAt) <= Date.parse(row.submitted_at)))
      approved.set(row.song_id, { id, submittedAt: row.submitted_at });
  }
  prefs.approvedTracks = Object.fromEntries(approved);
  for (const song of songs) song.spotify_id = approved.get(song.song_id)?.id ?? song.spotify_id;
  const pending = new Map<string, Contribution>();
  const pendingLinks = new Map<string, string>();
  for (const row of newest) {
    if (row.status !== "pending" && row.status !== "changes_requested") continue;
    const id = row.song_id;
    const linked = existing.get(id);
    const proposed = submittedTrack(account, row) ?? spotifyId(row.proposed_links);
    if (proposed && !pendingLinks.has(id)) pendingLinks.set(id, proposed);
    if (linked) {
      linked.spotify_id = pendingLinks.get(id) ?? linked.spotify_id;
      // Earlier builds could add a pending edit under a different proposed track.
      if (proposed && !prefs.includeMinor && linked.share < minimumShare("submissions"))
        excludedTracks.add("spotify:track:" + proposed);
      continue;
    }
    if (pending.has(id)) continue;
    pending.set(id, { song_id: id, title: row.song_title, artists: [],
      original: row.kind === "new", share: 0, plays: 0,
      spotify_id: proposed, approved_at: row.submitted_at });
  }
  for (const song of pending.values()) song.spotify_id ??= pendingLinks.get(song.song_id);
  await resolveTracks(pending.values(), account, guard);
  const tracked: Record<string, string> = {};
  for (const row of history.values()) {
    const id = pendingLinks.get(row.song_id) ?? pending.get(row.song_id)?.spotify_id;
    if (id && !row.instrumental && (row.status === "pending" || row.status === "changes_requested"))
      tracked[row.id] = "spotify:track:" + id;
  }
  prefs.pendingTracks = tracked;
  songs.push(...pending.values());
}

async function loadContributions(account: string, guard: () => void) {
  const songs: Contribution[] = [];
  const seen = new Set<string>();
  for (;;) {
    guard();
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
  return songs;
}

// An approval can refresh two linked playlists at once. Share the in-flight
// read, but always get fresh data on the next refresh.
const contributionReads = new Map<string, Promise<Contribution[]>>();
const reviewReads = new Map<string, Promise<Map<string, Contribution>>>();
function sharedRead<T>(pending: Map<string, Promise<T>>, account: string, load: () => Promise<T>) {
  const active = pending.get(account);
  if (active) return active;
  const request = load().finally(() => pending.delete(account));
  pending.set(account, request);
  return request;
}

async function contributions(account: string, prefs: Preferences, kind: Kind, guard: () => void) {
  const approved = kind === "reviewed" ? [] : await sharedRead(contributionReads, account, () => loadContributions(account, guard));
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
  const eligible: Contribution[] = [];
  const minor = (song: Contribution) => song.share < minimumShare(kind);
  const excludedTracks = new Set<string>();
  // A pending edit can supply a Spotify link, but only approved credit counts.
  // Keep this merge local because other playlist types share the same API read.
  const songs = kind === "submissions" ? approved.map(song => ({ ...song })) : approved;
  if (kind === "submissions") await mergeSubmittedSongs(account, prefs, guard, songs, excludedTracks);
  let excluded = 0;
  const reviews = withReviews(kind)
    ? new Map(await sharedRead(reviewReads, account, () => reviewedSongs(account, guard)))
    : new Map<string, Contribution>();
  for (const song of songs) {
    if (kind !== "submissions" && song.original) continue;
    if (!prefs.includeMinor && minor(song)) {
      if (!reviews.has(song.song_id)) excluded++;
      if (song.spotify_id) excludedTracks.add("spotify:track:" + song.spotify_id);
      continue;
    }
    const review = reviews.get(song.song_id);
    if (review) {
      const newer = review.approved_at && (!song.approved_at || Date.parse(review.approved_at) > Date.parse(song.approved_at));
      eligible.push({ ...song, spotify_id: song.spotify_id || review.spotify_id, approved_at: newer ? review.approved_at : song.approved_at });
      reviews.delete(song.song_id);
    } else eligible.push(song);
  }
  const filter = eligible.some(song => song.spotify_id && minor(song)) ? "Includes minor contributions" : "";
  for (const review of reviews.values()) eligible.push(review);
  eligible.sort((a, b) => compare(a, b) || a.title.localeCompare(b.title) || a.song_id.localeCompare(b.song_id));
  const linked = eligible.filter(song => /^[a-zA-Z0-9]{22}$/.test(song.spotify_id ?? ""));
  const tracks = [...new Set(linked.map(song => `spotify:track:${song.spotify_id}`))];
  return { tracks, filter, missing: eligible.length - linked.length, excluded, excludedTracks };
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

async function sync(host: Host, account: string, spotify: string, key: string, username: string, kind: Kind, link?: string): Promise<Feedback> {
  const session = lyssnaSessionIdentity();
  const guard = () => {
    if (withReviews(kind) && (readActAs() || !canReview(cachedLyssnaProfile()?.role)))
      throw new Error("Switch to your own reviewer account to sync reviews.");
    if (!session || session !== lyssnaSessionIdentity() || cachedLyssnaProfile()?.id !== account ||
        host.spotifyUsername() !== spotify) throw new Error("Account changed. Reopen Account settings.");
  };
  guard();
  const prefs = read(key);
  const platform = playlistPlatform();
  const api = platform?.PlaylistAPI;
  if (!api?.getContents || !api.add || !api.remove)
    throw new Error("Spotify playlist controls are unavailable. Reload Spotify.");
  const name = submissionPlaylistName(username, kind);
  if (!prefs.uri && link) {
    const id = parsePlaylistId(link);
    if (!id) throw new Error("Enter a Spotify playlist URL, URI or 22-character ID.");
    const uri = "spotify:playlist:" + id;
    const metadata = await api.getMetadata(uri).catch(() => undefined);
    guard();
    if (!metadata?.name || metadata.uri !== uri) throw new Error("Spotify couldn't find that playlist. Check the link or ID.");
    if (!owned(metadata, spotify) || metadata.canAdd === false || metadata.canRemove === false)
      throw new Error("Choose a playlist you own and can edit in Spotify.");
    for (const other of Object.keys(kinds) as Kind[]) {
      if (other !== kind && read(playlistKey(account, spotify, other)).uri === uri)
        throw new Error("This playlist is already linked to " + kinds[other] + " on this device.");
    }
    prefs.uri = uri;
    delete prefs.managed;
    prefs.managedName = metadata.name === name ? name : null;
    localStorage.setItem(key, JSON.stringify(prefs));
  }
  const { tracks, filter, missing, excluded, excludedTracks } = await contributions(account, prefs, kind, guard);
  const details = (excluded ? ` Excluded ${excluded} below ${minimumShare(kind)}% credit.` : "") +
    (missing ? ` ${missing} without Spotify links skipped.` : "");
  // Only clear the last managed rows for confirmed exclusions or closed submissions.
  const allFiltered = kind === "submissions" && excludedTracks.size > 0 &&
    (prefs.managed ?? []).every(uri => excludedTracks.has(uri));
  if (!tracks.length && !(prefs.uri && allFiltered))
    return { tone: "warning", message: "No matching tracks. No changes made." + details };
  guard();
  const wanted = new Set(tracks);
  const managed = new Set([...(prefs.managed ?? []), ...tracks]);
  let uri: string | null | undefined = prefs.uri;
  if (!uri) {
    // Another device may have created it since settings opened.
    if ((await ownedPlaylists(spotify))(name).length)
      throw new Error("A playlist with this name already exists. Link it instead.");
    guard();
    if (!platform?.RootlistAPI?.createPlaylist) throw new Error("Spotify playlist creation is unavailable.");
    localStorage.setItem(key, JSON.stringify({ ...prefs, managed: tracks }));
    uri = await platform.RootlistAPI.createPlaylist(name, { before: "start" });
  }
  if (!uri || !validPlaylist.test(uri)) throw new Error("Spotify couldn't create the playlist.");
  if (!prefs.uri) prefs.managedName = name;
  // Save before the first write so an interrupted refresh resumes on the same playlist.
  localStorage.setItem(key, JSON.stringify({ ...prefs, uri, managed: [...managed] }));
  // Relinking loses local history. Reconcile known exclusions too, leaving unrelated tracks alone.
  if (kind === "submissions") for (const track of excludedTracks) managed.add(track);
  const rows = prefs.uri ? (await playlistRows(api, uri)).filter(row => managed.has(row.uri)) : [];
  if (rows.some(row => !row.uid)) throw new Error("Spotify didn't provide playlist row IDs. Refresh again.");
  // Remove stale rows by UID without re-adding the qualifying tracks around them.
  const existing = rows.filter(row => wanted.has(row.uri));
  const obsolete = rows.filter(row => !wanted.has(row.uri));
  // Keep the matching end. New approvals normally require just one prepend or append.
  let prefix = 0, suffix = 0;
  const limit = Math.min(tracks.length, existing.length);
  while (prefix < limit && existing[prefix].uri === tracks[prefix]) prefix++;
  while (suffix < limit && existing.at(-1 - suffix)!.uri === tracks.at(-1 - suffix)) suffix++;
  const prepend = suffix > prefix;
  const add = prepend ? tracks.slice(0, tracks.length - suffix) : tracks.slice(prefix);
  const remove = prepend ? existing.slice(0, existing.length - suffix) : existing.slice(prefix);
  remove.push(...obsolete);
  logDiagnostic("lyrics", "playlist-sync", { kind, includeMinor: prefs.includeMinor, eligible: tracks.length,
    excluded, missing, obsolete: obsolete.length, adding: add.length, removing: remove.length });
  try {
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
    const final = add.length || remove.length ? (await playlistRows(api, uri)).filter(row => managed.has(row.uri)) : existing;
    if (final.length !== tracks.length || final.some((row, i) => row.uri !== tracks[i]))
      throw new Error("Spotify hasn't confirmed the new order. Refresh again to finish syncing.");
  } finally {
    // Spotify may have applied some batches even when the readback fails.
    if (add.length || remove.length) window.dispatchEvent(new CustomEvent(playlistContentsChanged, { detail: uri }));
  }
  localStorage.setItem(key, JSON.stringify({ ...prefs, uri, managed: tracks }));
  // Check Spotify only during migration or after a Lyssna username change.
  // A custom name permanently opts the linked playlist out of renaming.
  if (prefs.managedName !== null && prefs.managedName !== name) {
    const previous = prefs.managedName ?? "My Lyssna Submissions";
    const metadata = await api.getMetadata(uri);
    guard();
    if (metadata?.name === previous) await api.updateDetails(uri, { name });
    if (metadata?.name) {
      prefs.managedName = metadata.name === previous || metadata.name === name ? name : null;
      localStorage.setItem(key, JSON.stringify({ ...prefs, uri, managed: tracks }));
    }
  }
  const avatarUrl = cachedLyssnaProfile()?.avatarUrl;
  const orderLabel = (kind === "submissions" ? submissionOrders : orders)[prefs.order];
  const cover = JSON.stringify([kind, username, kind === "submissions" ? orderLabel : prefs.order, filter, avatarUrl]);
  if (cover !== prefs.cover) {
    try {
      const { file, missingAvatar } = await submissionCover(username, orderLabel, filter, kind, avatarUrl);
      if (missingAvatar && prefs.cover)
        return { tone: "warning", message: "Tracks synced. Couldn't load your profile picture. Previous cover kept. Refresh to retry." + details };
      guard();
      const imageUploadToken = await api.uploadImage(file);
      guard();
      if (!imageUploadToken) throw new Error("Missing cover upload token.");
      await api.updateDetails(uri, { imageUploadToken });
      if (missingAvatar)
        return { tone: "warning", message: "Tracks synced. Cover created without your profile picture. Refresh to retry." + details };
      localStorage.setItem(key, JSON.stringify({ ...prefs, uri, managed: tracks, cover }));
    } catch {
      return { tone: "warning", message: `${tracks.length} tracks synced. Cover update failed. Refresh to retry.` + details };
    }
  }
  return { tone: "success", message: `${tracks.length} tracks synced.` + details };
}

function refreshPlaylist(host: Host, account: string, spotify: string, username: string, kind: Kind, link?: string) {
  const key = playlistKey(account, spotify, kind);
  const current = running.get(key);
  if (current) return current;
  const job = (async () => {
    // Persist the start, including failed attempts, so a broken link cannot
    // trigger a tight retry loop. Uploads during the job remain newer.
    localStorage.setItem(key, JSON.stringify({ ...read(key), reviewScheduleActive: withReviews(kind), lastRun: Date.now() }));
    return sync(host, account, spotify, key, username, kind, link);
  })().catch((error): Feedback => ({
    tone: "error", message: error instanceof Error ? error.message : "Couldn't update the playlist. Try refreshing again.",
  })).finally(() => {
    running.delete(key);
    changes.dispatchEvent(new Event("schedule"));
  });
  running.set(key, job);
  changes.dispatchEvent(new Event("start"));
  return job;
}

export function startSubmissionPlaylist(host: Host, notifications: LyssnaNotifications) {
  const types = Object.keys(kinds) as Kind[];
  const stops = types.map(kind => startSchedule(host, notifications, kind));
  let timer: number | undefined;
  let generation = 0;
  let scanned: string | undefined;
  async function discover(run: number, attempt = 0) {
    const retry = () => {
      if (generation === run && attempt < 3)
        timer = window.setTimeout(() => void discover(run, attempt + 1), 2000 * 2 ** attempt);
    };
    try {
      const profile = cachedLyssnaProfile();
      if (!profile?.id || !profile.username || readActAs() || !navigator.onLine) return;
      const account = profile.id;
      const spotify = host.spotifyUsername();
      if (!spotify) return retry();
      const reviewer = canReview(profile.role);
      const identity = JSON.stringify([profile.id, spotify, profile.username, reviewer]);
      if (scanned === identity) return;
      // Spotify's username can become available after the initial schedule check.
      changes.dispatchEvent(new Event("schedule"));
      const keyFor = (kind: Kind) => playlistKey(account, spotify, kind);
      // Unlink keeps a preferences record. Only adopt on an unconfigured client.
      const fresh = (kind: Kind) => !running.has(keyFor(kind)) && localStorage.getItem(keyFor(kind)) === null;
      const candidates = types.filter(kind => (reviewer || !withReviews(kind)) && fresh(kind));
      if (!candidates.length) return;
      const current = () => generation === run && !readActAs() && host.spotifyUsername() === spotify &&
        cachedLyssnaProfile()?.id === profile.id;
      const find = await ownedPlaylists(spotify, true);
      let incomplete = false;
      for (const kind of candidates) {
        if (!current()) return;
        const name = submissionPlaylistName(profile.username, kind);
        const matches = find(name);
        if (matches.length !== 1 || !fresh(kind)) continue;
        const uri = matches[0];
        const metadata = await playlistPlatform()?.PlaylistAPI?.getMetadata?.(uri).catch(() => undefined);
        if (!current()) return;
        if (!metadata) { incomplete = true; continue; }
        if (metadata.uri !== uri || !owned(metadata, spotify) ||
            metadata.canAdd === false || metadata.canRemove === false ||
            normalizeName(metadata.name ?? "") !== normalizeName(name) || !fresh(kind) ||
            types.some(other => read(keyFor(other)).uri === uri)) continue;
        const key = keyFor(kind);
        const prefs: Preferences = { ...read(key), uri, managedName: metadata.name === name ? name : null,
          lastRun: kind === "submissions" ? undefined : Date.now(), reviewScheduleActive: withReviews(kind) };
        localStorage.setItem(key, JSON.stringify(prefs));
        changes.dispatchEvent(new Event("linked"));
        changes.dispatchEvent(new Event("schedule"));
      }
      if (incomplete) retry();
      else scanned = identity;
    } catch { retry(); }
  }
  const start = () => {
    window.clearTimeout(timer);
    const run = ++generation;
    timer = window.setTimeout(() => void discover(run), 1500);
  };
  stops.push(subscribeLyssnaAccount(start), subscribeActAs(start), () => {
    generation++;
    window.clearTimeout(timer);
    window.removeEventListener("online", start);
  });
  window.addEventListener("online", start);
  start();
  return () => stops.forEach(stop => stop());
}

function startSchedule(host: Host, notifications: LyssnaNotifications, kind: Kind) {
  let timer: number | undefined;
  const startedAt = Date.now();
  function schedule(upload = false) {
    window.clearTimeout(timer);
    const profile = cachedLyssnaProfile();
    const spotify = host.spotifyUsername();
    if (!profile?.id || !spotify || readActAs() || (withReviews(kind) && !canReview(profile.role))) return;
    const key = playlistKey(profile.id, spotify, kind);
    try {
      const prefs = read(key);
      if (!prefs.uri || prefs.schedule === "manual") return;
      const now = Date.now();
      // A newly discovered Submissions playlist hasn't synced on this client yet.
      const onUpload = kind === "submissions" && prefs.schedule === "upload";
      if (!prefs.lastRun && !onUpload) {
        prefs.lastRun = now - 1;
        localStorage.setItem(key, JSON.stringify(prefs));
      }
      const lastRun = prefs.lastRun ?? 0;
      let due: number;
      if (prefs.schedule === "upload") {
        const stamp = key + ".upload";
        // Pending uploads on another client need not produce a notification.
        // A refresh attempt since startup already covers this check.
        const catchUp = (onUpload && lastRun < startedAt) || (withReviews(kind) && !prefs.reviewScheduleActive);
        let latest = upload ? now : Number(localStorage.getItem(stamp));
        if (catchUp && latest <= lastRun) latest = Math.max(now, lastRun + 1);
        for (const entry of kind === "reviewed" ? [] : notifications.snapshot().entries) {
          if (entry.kind === "submission.approved" || (kind === "submissions" &&
              ["submission.rejected", "submission.replaced", "submission.withdrawn"].includes(entry.kind))) {
            const approved = Date.parse(entry.created_at);
            if (approved > latest && approved <= now) latest = approved;
          }
        }
        if (latest <= lastRun) return;
        localStorage.setItem(stamp, String(latest));
        due = Math.max(latest + 5000, lastRun + 60_000);
      } else {
        due = lastRun + Number(prefs.schedule) * 3_600_000;
      }
      if (running.has(key) || !Number.isFinite(due) || !navigator.onLine) return;
      if (due > now) timer = window.setTimeout(schedule, Math.min(due - now, 7 * 86_400_000));
      else void refreshPlaylist(host, profile.id, spotify, profile.username, kind);
    } catch { /* Invalid or inaccessible settings never create a playlist. */ }
  }
  const uploaded = () => { if (kind !== "reviewed") schedule(true); };
  const approved = (event: Event) => {
    if (withReviews(kind) && (event as CustomEvent).detail === cachedLyssnaProfile()?.id) schedule(true);
  };
  window.addEventListener(reviewApproved, approved);
  const update = () => schedule();
  const stopAccount = subscribeLyssnaAccount(update);
  const stopNotifications = notifications.subscribe(update);
  const stopActAs = subscribeActAs(update);
  changes.addEventListener("schedule", update);
  window.addEventListener(syncFeedbackChanged, uploaded);
  window.addEventListener("online", update);
  document.addEventListener("visibilitychange", update);
  schedule();
  return () => {
    window.clearTimeout(timer);
    stopAccount();
    stopNotifications();
    stopActAs();
    changes.removeEventListener("schedule", update);
    window.removeEventListener(reviewApproved, approved);
    window.removeEventListener(syncFeedbackChanged, uploaded);
    window.removeEventListener("online", update);
    document.removeEventListener("visibilitychange", update);
  };
}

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
        onChange={value => { props.setFeedback(undefined); setSelected(value as Kind); }}>
        {(Object.keys(kinds) as Kind[]).filter(key => reviewer || !withReviews(key)).map(key =>
          <option key={key} value={key}>{kinds[key]}</option>)}
      </Dropdown>
    </SettingRow>
    <PlaylistControls key={kind} kind={kind} {...props} />
  </>;
}

function PlaylistControls({ host, account, spotify, username, setFeedback, kind }: PlaylistProps & { kind: Kind }) {
  const key = playlistKey(account, spotify, kind);
  const [prefs, setPrefs] = useState(() => {
    try { return read(key); } catch { return undefined; }
  });
  const [task, setTask] = useState(() => running.get(key));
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
    void ownedPlaylists(spotify).then(find => find(name)).then(
      found => { if (live) setMatches(found); },
      () => { if (live) setMatches(null); },
    );
    return () => { live = false; };
  }, [name, spotify, uri, task, retry]);
  useEffect(() => {
    const linked = () => {
      try { setPrefs(read(key)); } catch { setPrefs(undefined); }
    };
    changes.addEventListener("linked", linked);
    return () => changes.removeEventListener("linked", linked);
  }, [key]);
  useEffect(() => {
    const started = () => {
      const job = running.get(key);
      if (job) {
        setFeedback(undefined);
        setForget(false);
        setTask(job);
      }
    };
    changes.addEventListener("start", started);
    started();
    return () => changes.removeEventListener("start", started);
  }, [key, setFeedback]);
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
  }, [key, task, setFeedback]);
  if (!prefs) return <FeedbackNotice tone="error">Couldn't read the saved Lyssna playlist. Check Spotify's local storage.</FeedbackNotice>;

  function save(next: Preferences) {
    try {
      if (running.has(key)) return;
      if (!next.uri) localStorage.removeItem(key + ".upload");
      localStorage.setItem(key, JSON.stringify(next));
      setPrefs(next);
      setFeedback(undefined);
      setForget(false);
      if (kind === "submissions" && next.uri && next.schedule !== "manual" && next.includeMinor !== prefs?.includeMinor)
        void refreshPlaylist(host, account, spotify, username, kind);
      changes.dispatchEvent(new Event("schedule"));
    } catch {
      setFeedback({ tone: "error", message: "Couldn't save your playlist settings." });
    }
  }
  const playlistId = uri?.split(":")[2];
  const match = matches?.length === 1 ? matches[0] : undefined;
  const target = uri ? undefined : link.trim() || match;
  const help = uri && kind === "submissions" ? "Refresh to use the Spotify releases linked to your submissions and update the artwork." :
    uri ? "Refresh to update tracks and artwork." :
    task ? "Syncing your playlist..." :
    link.trim() ? "Link a playlist you own. Sync updates its tracks and artwork." :
    matches === undefined ? "Checking your Spotify library..." :
    matches === null ? "Couldn't check your library. Retry or paste a playlist URL or ID." :
    match ? "Found a matching playlist in your library. Link it to sync tracks and artwork on this device." :
    matches.length ? "Several playlists match. Paste the URL or ID of the one you want to sync." :
    "Create a playlist or paste the URL or ID of one you already own to sync its tracks and artwork.";
  return <>
    <SettingRow settingId="submission-playlist-order" label="Playlist order">
      <Dropdown className="settings-select" aria-label="Playlist order" disabled={!!task} value={prefs.order}
        onChange={order => save({ ...prefs, order: order as Preferences["order"] })}>
        {Object.entries(kind === "submissions" ? submissionOrders : orders).filter(([value]) => !withReviews(kind) || ["newest", "oldest", "title"].includes(value))
          .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Dropdown>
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
      <Dropdown className="settings-select" aria-label="Automatic refresh" disabled={!!task} value={prefs.schedule}
        onChange={schedule => save({ ...prefs, schedule: schedule as Preferences["schedule"], lastRun: Date.now() })}>
        {schedules.map(([value, label]) => <option key={value} value={value}>{value === "upload" && withReviews(kind)
          ? kind === "reviewed" ? "On approval" : "On upload or approval" : label}</option>)}
      </Dropdown>
    </SettingRow>
    <SettingRow settingId="submission-playlist" label={name} stacked={!uri} help={help}
      keywords="playlist link existing Spotify URL ID sync device">
      <div className={uri ? "settings-actions lyssna-account-actions" : "lyssna-account-form"}>
        {!uri && <input type="text" aria-label="Spotify playlist URL or ID" autoComplete="off" spellCheck={false}
          disabled={!!task} value={link} placeholder={match?.split(":")[2] ?? "Spotify playlist URL or ID"}
          onChange={event => setLink(event.target.value)} />}
        {match && !link.trim() && <button type="button" className="pill outline"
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
