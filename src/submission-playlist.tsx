import { listen, onVisibilityChange } from "./listen";
import { ignoreFailure } from "./ignore-failure";
import { cachedParser, readLocal, writeLocal, writeLocalJson } from "./local-storage";
import { orders } from "./contribution-order";
import { normalizeName, owned, ownedPlaylists, playlistPlatform, syncPlaylistRows } from "./submission-library";
import type { Feedback } from "./feedback-notice";
import type { Host } from "./host";
import { cachedLyssnaProfile, lyssnaSessionIdentity, subscribeLyssnaAccount } from "./lyssna-account";
import { readActAs, subscribeActAs } from "./lyssna-act-as";
import type { LyssnaNotification, LyssnaNotifications } from "./lyssna-notifications";
import { syncFeedbackChanged } from "./creator/submission-feedback";
import { cataloguePlaylist, playlistId as parsePlaylistId } from "./spotify-song";
import { playlistTitles as kinds, submissionCover } from "./submission-cover";
import { contributions, minimumShare, withReviews } from "./submission-history";
import { canReview, reviewApproved } from "./creator/review-api";

export type Kind = keyof typeof kinds;
const types = Object.keys(kinds) as Kind[];
export const submissionOrders = { ...orders, newest: "Newest first", oldest: "Oldest first" };
export const schedules = [
  ["upload", "On Upload"], ["6", "Every 6 hours"], ["12", "Every 12 hours"],
  ["24", "Every 24 hours"], ["72", "Every 3 days"], ["168", "Every 7 days"], ["manual", "Manual only"],
] as const;
export type Preferences = {
  pendingTracks?: Record<string, string>;
  approvedTracks?: Record<string, { id: string; submittedAt: string }>;
  order: keyof typeof orders; includeMinor: boolean; uri?: string; managed?: string[]; cover?: string;
  reviewScheduleActive?: boolean; schedule: typeof schedules[number][0]; lastRun?: number; managedName?: string | null;
};
export const submissionPlaylistName = (username: string, kind: Kind = "submissions") => `${username.replace(/^@/, "")}'s Lyssna ${kinds[kind]}`;

const running = new Map<string, Promise<Feedback>>();
export const playlistJob = (key: string) => running.get(key);
export const playlistChanges = new EventTarget();
const reschedule = () => playlistChanges.dispatchEvent(new Event("schedule"));
export const playlistKey = (account: string, spotify: string, kind: Kind) =>
  `lyssna.${kind === "submissions" ? "submission" : kind}-playlist.${account}.${encodeURIComponent(spotify)}`;
export const readPlaylist = (key: string) => parsePlaylist(readLocal(key));

function parsePlaylist(raw: string | null): Preferences {
  const defaults: Preferences = { order: "newest", includeMinor: false, schedule: "upload" };
  if (!raw) return defaults;
  const data = JSON.parse(raw) as Preferences;
  if ((data.uri && !cataloguePlaylist.test(data.uri)) || !Object.hasOwn(orders, data.order) ||
      (data.schedule !== undefined && !schedules.some(([id]) => id === data.schedule)))
    throw new Error("Invalid saved playlist settings.");
  return { ...defaults, ...data, includeMinor: data.includeMinor === true };
}

async function sync(host: Host, account: string, spotify: string, key: string, username: string,
  kind: Kind, prefs: Preferences, link?: string): Promise<Feedback> {
  const session = lyssnaSessionIdentity();
  const guard = () => {
    const profile = cachedLyssnaProfile();
    if (withReviews(kind) && (readActAs() || !canReview(profile?.role)))
      throw new Error("Switch to your own reviewer account to sync reviews.");
    if (!session || session !== lyssnaSessionIdentity() || profile?.id !== account ||
        host.spotifyUsername() !== spotify) throw new Error("Account changed. Reopen Account settings.");
  };
  guard();
  const platform = playlistPlatform();
  const api = platform?.PlaylistAPI;
  if (!api?.getContents || !api.add || !api.remove)
    throw new Error("Spotify playlist controls are unavailable. Reload Spotify.");
  const name = submissionPlaylistName(username, kind);
  if (!prefs.uri && link) {
    const id = parsePlaylistId(link);
    if (!id) throw new Error("Enter a Spotify playlist URL, URI or 22-character ID.");
    const uri = "spotify:playlist:" + id;
    const metadata = await api.getMetadata(uri).catch(ignoreFailure);
    guard();
    if (!metadata?.name || metadata.uri !== uri) throw new Error("Spotify couldn't find that playlist. Check the link or ID.");
    if (!owned(metadata, spotify) || metadata.canAdd === false || metadata.canRemove === false)
      throw new Error("Choose a playlist you own and can edit in Spotify.");
    for (const other of types) {
      if (other !== kind && readPlaylist(playlistKey(account, spotify, other)).uri === uri)
        throw new Error("This playlist is already linked to " + kinds[other] + " on this device.");
    }
    prefs.uri = uri;
    delete prefs.managed;
    prefs.managedName = metadata.name === name ? name : null;
    writeLocalJson(key, prefs);
  }
  const selection = await contributions(account, prefs, kind, guard);
  const { tracks, wanted, filter, missing, excluded, excludedTracks } = selection;
  const details = (excluded ? ` Excluded ${excluded} below ${minimumShare(kind)}% credit.` : "") +
    (missing ? ` ${missing} without Spotify links skipped.` : "");
  // Only clear the last managed rows for confirmed exclusions or closed submissions.
  const allFiltered = kind === "submissions" && excludedTracks.size > 0 &&
    (prefs.managed ?? []).every(uri => excludedTracks.has(uri));
  if (!tracks.length && !(prefs.uri && allFiltered))
    return { tone: "warning", message: "No matching tracks. No changes made." + details };
  guard();
  // Reuse both the set and the ordered array on unchanged refreshes.
  let managed = wanted;
  const previous = prefs.managed;
  if (previous != null && (!Array.isArray(previous) || previous.length !== tracks.length ||
      previous.some((uri, i) => uri !== tracks[i]))) {
    managed = new Set(previous);
    for (const track of tracks) managed.add(track);
  }
  let uri: string | null | undefined = prefs.uri;
  if (!uri) {
    // Another device may have created it since settings opened.
    if ((await ownedPlaylists(spotify, [name]))[0].length)
      throw new Error("A playlist with this name already exists. Link it instead.");
    guard();
    if (!platform?.RootlistAPI?.createPlaylist) throw new Error("Spotify playlist creation is unavailable.");
    writeLocalJson(key, { ...prefs, managed: tracks });
    uri = await platform.RootlistAPI.createPlaylist(name, { before: "start" });
  }
  if (!uri || !cataloguePlaylist.test(uri)) throw new Error("Spotify couldn't create the playlist.");
  if (!prefs.uri) prefs.managedName = name;
  // Save the full managed set before changing Spotify, so interrupted syncs
  // can resume. Reuse the final JSON when those tracks already match.
  const serialize = (managed = tracks, cover = prefs.cover) => JSON.stringify({ ...prefs, uri, managed, cover });
  const snapshot = managed === wanted ? serialize() : undefined;
  writeLocal(key, snapshot ?? serialize([...managed]));
  // Relinking loses local history. Reconcile known exclusions too, leaving unrelated tracks alone.
  if (kind === "submissions" && excludedTracks.size) {
    if (managed === wanted) managed = new Set(tracks);
    for (const track of excludedTracks) managed.add(track);
  }
  await syncPlaylistRows(api, uri, guard, {
    ...selection, linked: !!prefs.uri, managed, kind, includeMinor: prefs.includeMinor,
  });
  writeLocal(key, snapshot ?? serialize());
  // Check Spotify only during migration or after a Lyssna username change.
  // A custom name permanently opts the linked playlist out of renaming.
  if (prefs.managedName !== null && prefs.managedName !== name) {
    const priorName = prefs.managedName ?? "My Lyssna Submissions";
    const metadata = await api.getMetadata(uri);
    guard();
    if (metadata?.name === priorName) await api.updateDetails(uri, { name });
    if (metadata?.name) {
      prefs.managedName = metadata.name === priorName || metadata.name === name ? name : null;
      writeLocal(key, serialize());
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
      writeLocal(key, serialize(tracks, cover));
    } catch {
      return { tone: "warning", message: `${tracks.length} tracks synced. Cover update failed. Refresh to retry.` + details };
    }
  }
  return { tone: "success", message: `${tracks.length} tracks synced.` + details };
}

export function refreshPlaylist(host: Host, account: string, spotify: string, username: string, kind: Kind, link?: string) {
  const key = playlistKey(account, spotify, kind);
  const current = running.get(key);
  if (current) return current;
  let savedStart = false;
  const job = (async () => {
    // Persist the start, including failed attempts, so a broken link cannot
    // trigger a tight retry loop. Uploads during the job remain newer.
    const prefs = { ...readPlaylist(key), reviewScheduleActive: withReviews(kind), lastRun: Date.now() };
    writeLocalJson(key, prefs);
    savedStart = true;
    return sync(host, account, spotify, key, username, kind, prefs, link);
  })().catch((error): Feedback => ({
    tone: "error", message: error instanceof Error ? error.message : "Couldn't update the playlist. Try refreshing again.",
  })).finally(() => {
    running.delete(key);
    // A failed storage write leaves this playlist due. Retrying immediately
    // would block Spotify until storage became writable again.
    if (savedStart) reschedule();
  });
  running.set(key, job);
  playlistChanges.dispatchEvent(new Event("start"));
  return job;
}

export function startSubmissionPlaylist(host: Host, notifications: LyssnaNotifications) {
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
      reschedule();
      const keyFor = (kind: Kind) => playlistKey(account, spotify, kind);
      // Unlink keeps a preferences record. Only adopt on an unconfigured client.
      const fresh = (kind: Kind) => !running.has(keyFor(kind)) && readLocal(keyFor(kind)) === null;
      const candidates = types.filter(kind => (reviewer || !withReviews(kind)) && fresh(kind));
      if (!candidates.length) return;
      const current = () => generation === run && !readActAs() && host.spotifyUsername() === spotify &&
        cachedLyssnaProfile()?.id === profile.id;
      const names = candidates.map(kind => submissionPlaylistName(profile.username, kind));
      const found = await ownedPlaylists(spotify, names, true);
      let incomplete = false;
      for (let index = 0; index < candidates.length; index++) {
        if (!current()) return;
        const kind = candidates[index];
        const name = names[index];
        const matches = found[index];
        if (matches.length !== 1 || !fresh(kind)) continue;
        const uri = matches[0];
        const metadata = await playlistPlatform()?.PlaylistAPI?.getMetadata?.(uri).catch(ignoreFailure);
        if (!current()) return;
        if (!metadata) { incomplete = true; continue; }
        if (metadata.uri !== uri || !owned(metadata, spotify) ||
            metadata.canAdd === false || metadata.canRemove === false ||
            normalizeName(metadata.name ?? "") !== normalizeName(name) || !fresh(kind) ||
            types.some(other => readPlaylist(keyFor(other)).uri === uri)) continue;
        const key = keyFor(kind);
        const prefs: Preferences = { ...readPlaylist(key), uri, managedName: metadata.name === name ? name : null,
          lastRun: kind === "submissions" ? undefined : Date.now(), reviewScheduleActive: withReviews(kind) };
        writeLocalJson(key, prefs);
        playlistChanges.dispatchEvent(new Event("linked"));
        reschedule();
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
  const stopSchedule = startSchedule(host, notifications, start);
  return () => {
    generation++;
    window.clearTimeout(timer);
    stopSchedule();
  };
}

// Only Submissions also responds to closures. A published page is immutable.
// Reuse its dates until a future entry becomes eligible or the clock rolls back.
type Times = { approval: number; submission: number; next: number; count: number };
const pageTimes = new WeakMap<readonly LyssnaNotification[], Times>();
function submissionTimes(notifications: LyssnaNotifications, now: number) {
  const { entries } = notifications.snapshot();
  const previous = pageTimes.get(entries);
  if (previous?.count === entries.length && previous.submission <= now && now < previous.next) return previous;
  let approval = -Infinity, submission = -Infinity, next = Infinity;
  for (const entry of entries) {
    const approved = entry.kind === "submission.approved";
    if (!approved && !["submission.rejected", "submission.replaced", "submission.withdrawn"].includes(entry.kind)) continue;
    const time = Date.parse(entry.created_at);
    if (time <= now) {
      submission = Math.max(submission, time);
      if (approved) approval = Math.max(approval, time);
    } else if (time < next) next = time;
  }
  const result = { approval, submission, next, count: entries.length };
  pageTimes.set(entries, result);
  return result;
}

function startSchedule(host: Host, notifications: LyssnaNotifications, discover: () => void) {
  const timers: Partial<Record<Kind, number>> = {};
  const startedAt = Date.now();
  // A saved playlist can contain thousands of tracks. Only the scheduler
  // shares parsed preferences. Editors always get a fresh object.
  const parsers: Partial<Record<Kind, typeof parsePlaylist>> = {};
  function schedule(kinds: Kind[], upload = false) {
    // Cancel first. An account change must also stop timers for lost access.
    for (const kind of kinds) window.clearTimeout(timers[kind]);
    const profile = cachedLyssnaProfile();
    const spotify = host.spotifyUsername();
    if (!profile?.id || !spotify || readActAs()) return;
    const now = Date.now();
    let updates: Times | undefined;
    for (const kind of kinds) {
      if (withReviews(kind) && !canReview(profile.role)) continue;
      const key = playlistKey(profile.id, spotify, kind);
      try {
        const raw = readLocal(key);
        if (!raw) continue;
        const parse = parsers[kind] ??= cachedParser(parsePlaylist);
        const prefs = parse(raw);
        if (!prefs.uri || prefs.schedule === "manual") continue;
        // A newly discovered Submissions playlist hasn't synced on this client yet.
        const onUpload = kind === "submissions" && prefs.schedule === "upload";
        let lastRun = prefs.lastRun ?? 0;
        if (!lastRun && !onUpload) {
          lastRun = now - 1;
          writeLocalJson(key, { ...prefs, lastRun });
        }
        let due: number;
        if (prefs.schedule === "upload") {
          const stamp = key + ".upload";
          // Pending uploads on another client need not produce a notification.
          // A refresh attempt since startup already covers this check.
          const catchUp = (onUpload && lastRun < startedAt) || (withReviews(kind) && !prefs.reviewScheduleActive);
          let latest = upload ? now : Number(readLocal(stamp));
          if (catchUp && latest <= lastRun) latest = Math.max(now, lastRun + 1);
          if (kind !== "reviewed" && latest < now) {
            updates ??= submissionTimes(notifications, now);
            latest = Math.max(latest, onUpload ? updates.submission : updates.approval);
          }
          if (latest <= lastRun) continue;
          writeLocal(stamp, String(latest));
          due = Math.max(latest + 5000, lastRun + 60_000);
        } else {
          due = lastRun + Number(prefs.schedule) * 3_600_000;
        }
        if (running.has(key) || !Number.isFinite(due) || !navigator.onLine) continue;
        if (due > now) timers[kind] = window.setTimeout(() => schedule([kind]), Math.min(due - now, 7 * 86_400_000));
        else void refreshPlaylist(host, profile.id, spotify, profile.username, kind);
      } catch { /* Invalid or inaccessible settings never create a playlist. */ }
    }
  }

  const update = () => schedule(types);
  const restart = () => {
    update();
    discover();
  };
  const stops = [
    subscribeLyssnaAccount(restart),
    subscribeActAs(restart),
    notifications.subscribe(update),
    listen(playlistChanges, "schedule", update),
    listen(window, "online", restart),
    onVisibilityChange(update),
    listen(window, syncFeedbackChanged, () => schedule(types.filter(kind => kind !== "reviewed"), true)),
    listen(window, reviewApproved, event => {
      if ((event as CustomEvent).detail === cachedLyssnaProfile()?.id) schedule(types.filter(withReviews), true);
    }),
  ];
  restart();
  return () => {
    for (const kind of types) window.clearTimeout(timers[kind]);
    for (const stop of stops) stop();
  };
}
