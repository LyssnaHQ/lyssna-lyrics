import { retryAfterMs } from "./retry-after";
import type { Host, Track } from "./host";
import { logDiagnostic } from "./diagnostics";
import { lyricsChanged, parseLocalTtml } from "./local-lyrics";
import { hasLyssnaSession, lyssnaAccess, lyssnaAccountRequest, lyssnaSessionIdentity } from "./lyssna-account";
import { lyssnaRequest } from "./lyssna-api";
import type { Line, Lyrics, LyssnaContributor, LyssnaReviewer } from "./lyssna/types";
import { normalizeIsrc, spotifyTrackMetadata } from "./spotify-track-metadata";
import { knownCalendar, localGimmickTime, parseSongGimmicks, rememberCalendar, type SongGimmicks } from "./lyssna-gimmicks";

// What the lyrics route answers: Lyssna's lyrics (a song), Apple Music's through Lyssna (an apple_id), or a
// recording marked instrumental (no song and no lyrics).
type LyricsView = {
  source?: "lyssna" | "apple_music";
  song?: { id: string; instrumental?: boolean };
  apple_id?: string;
  isrc?: string;
  instrumental?: boolean;
  credit?: { text?: string };
  revision_id?: string;
  status?: "approved" | "pending" | "changes_requested";
  ttml: string;
  offset_ms: number;
  timing_kind?: Lyrics["timing_kind"];
  available?: Lyrics["available"];
  contributors?: LyssnaContributor[];
  reviewers?: LyssnaReviewer[];
};
type LyricsResponse = (LyricsView | { source: null; available?: Lyrics["available"] }) & {
  gimmicks?: unknown; error?: string; message?: string;
};
type CacheEntry = {
  value: LyricsView | null;
  available?: Lyrics["available"];
  gimmicks?: SongGimmicks;
  etag?: string;
  reviewersChecked?: true;
  freshUntil: number;
  maxAge: number;
};
type LookupResult = { value?: LyricsView | null; gimmicks?: SongGimmicks; available?: Lyrics["available"]; checkedAt?: number };
export type SubmittedRevision = { songId: string; revision: string; base?: string; pending?: boolean; ttml?: string };
const submissionRetryDelays = [1500, 5000, 15000];
type RecentUpload = SubmittedRevision & {
  expires: number;
  session: symbol | undefined;
  preview?: LyricsView;
  previous: Set<string>;
  retries: number;
  retry?: number;
  fallback?: { value: LyricsView; confirmedAt: number };
};

const cacheName = "lyssna-lyrics.api-curated";
const cacheLimit = 96;
const hotResponseLimit = 12;
const memory = new Map<string, CacheEntry>();
const persisted = new WeakSet<CacheEntry>();
const pending = new Map<string, Promise<LookupResult | undefined>>();
const preloadAliases = new Map<string, string>();
const cooling = new Map<string, number>();
const refreshes = new Set<string>();
const uploads = new Map<string, RecentUpload>();
const trackIsrc = new Map<string, string>();
const songPaths = new Map<string, Set<string>>();
// Raw responses stay cached for offline use. Keeping every decoded song as
// long as its response also pins its words, readings and derived views.
const parsed = new WeakMap<LyricsView, { isrc?: string; duration?: number; lyrics: WeakRef<Lyrics> }>();
const appleCredits = new Map<string, Promise<boolean | undefined>>();
const contributorRequests = new Map<string, Promise<LyssnaContributor[] | undefined>>();
type AppleSong = { trackId: number; trackName: string; artistName: string; trackTimeMillis: number };
const appleSearches = new Map<string, { expires: number; result: Promise<AppleSong[] | undefined> }>();
const pendingAuthors = new Map<string, Promise<LyssnaContributor | undefined>>();
const songwriters = new Map<string, { expires: number; value: Promise<string[]> }>();
let disk: Promise<Cache | undefined> | undefined;
let writes = Promise.resolve();
let cacheGeneration = 0;
let appleSearchRetryAt = 0;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export function readLyssnaContributors(songId: string) {
  if (!uuid.test(songId)) return Promise.resolve(undefined);
  const existing = contributorRequests.get(songId);
  if (existing) return existing;
  const request = (async () => {
    const response = await lyssnaRequest(`/v1/songs/${songId}/contributors`, { revalidate: true });
    if (!response?.ok) return;
    const people = await response.json() as LyssnaContributor[];
    if (Array.isArray(people) && people.every(person => Number.isFinite(person?.share))) return people;
  })().catch(() => undefined).finally(() => contributorRequests.delete(songId));
  contributorRequests.set(songId, request);
  return request;
}

export function readLyssnaAppleCredit(songId: string, revisionId: string) {
  if (!uuid.test(songId) || !uuid.test(revisionId)) return Promise.resolve(false);
  const existing = appleCredits.get(revisionId);
  if (existing) return existing;

  const request = (async () => {
    const response = await lyssnaRequest(`/v1/songs/${songId}/revisions`);
    if (!response?.ok) return;
    const revisions = await response.json() as { id: string; parent_id?: string; source: string; timing_kind?: Lyrics["timing_kind"] }[];
    if (!Array.isArray(revisions)) return;
    const byId = new Map(revisions.map(revision => [revision.id, revision]));
    if (!byId.has(revisionId)) return;
    let revision = byId.get(revisionId);
    while (revision) {
      if (revision.source === "apple_music") return revision.timing_kind === "word";
      byId.delete(revision.id);
      revision = revision.parent_id ? byId.get(revision.parent_id) : undefined;
    }
    return false;
  })().catch(() => undefined).then(credited => {
    if (credited === undefined && appleCredits.get(revisionId) === request) appleCredits.delete(revisionId);
    return credited;
  });
  appleCredits.set(revisionId, request);
  if (appleCredits.size > cacheLimit) appleCredits.delete(appleCredits.keys().next().value!);
  return request;
}

export function readLyssnaPendingAuthor(revisionId: string) {
  if (!uuid.test(revisionId)) return Promise.resolve(undefined);
  const cached = pendingAuthors.get(revisionId);
  if (cached) return cached;
  const request = load().catch(() => undefined).then(author => {
    if (!author && pendingAuthors.get(revisionId) === request) pendingAuthors.delete(revisionId);
    return author;
  });
  pendingAuthors.set(revisionId, request);
  if (pendingAuthors.size > cacheLimit) pendingAuthors.delete(pendingAuthors.keys().next().value!);
  return request;

  async function load(): Promise<LyssnaContributor | undefined> {
    // New pending syncs have an author, but no awarded contribution shares yet.
    const revision = await lyssnaRequest(`/v1/revisions/${revisionId}`);
    if (!revision?.ok) return;
    const { author_id } = await revision.json() as { author_id?: string };
    if (!author_id || !uuid.test(author_id)) return;
    const profile = await lyssnaRequest(`/v1/users/${author_id}`);
    if (!profile?.ok) return;
    const { username, avatar_url } = await profile.json() as { username?: string; avatar_url?: string | null };
    if (typeof username !== "string" || !username.trim()) return;
    return { user_id: author_id, username, avatar_url: avatar_url ?? undefined, share: 0 };
  }
}

export function readLyssnaSongwriters(songId: string) {
  if (!uuid.test(songId)) return Promise.resolve([]);
  const cached = songwriters.get(songId);
  if (cached && cached.expires > Date.now()) return cached.value;

  const entry = { expires: Infinity, value: load() };
  songwriters.set(songId, entry);
  if (songwriters.size > cacheLimit) songwriters.delete(songwriters.keys().next().value!);
  return entry.value;

  async function load() {
    try {
      const response = await lyssnaRequest(`/v1/songs/${songId}`);
      if (!response?.ok) return [];
      const { credits } = await response.json() as { credits?: { role: string; name: string }[] };
      return [...new Set(credits?.flatMap(({ role, name }) =>
        /^(writer|composer|lyricist)$/i.test(role) && name.trim() ? [name.trim()] : []) ?? [])];
    } catch {
      return [];
    } finally {
      entry.expires = Date.now() + 60_000;
    }
  }
}

// Leave older TTML on disk. Keep the next track's duration aliases hot,
// and retain the original fallback if Spotify blocks Cache Storage.
function trimResponses() {
  if (memory.size <= hotResponseLimit) return;
  const preload = new Set(preloadAliases.values());
  for (const [path, entry] of memory) {
    if (memory.size <= hotResponseLimit) break;
    if (persisted.has(entry) && !preload.has(path)) memory.delete(path);
  }
}

function remember(path: string, entry: CacheEntry) {
  memory.delete(path);
  memory.set(path, entry);
  trimResponses();
  if (memory.size > cacheLimit) memory.delete(memory.keys().next().value!);
}

function diskCache() {
  return disk ??= (globalThis.caches?.open(cacheName) ?? Promise.resolve(undefined)).catch(() => undefined);
}

// Cache Storage is scoped to the plugin's Spotify origin. These entries contain
// response data and validators only, with no install headers or tokens.
const cacheUrl = (path: string) => new URL(path, "https://api.lyssna.org").href;

async function readCache(path: string, current: () => boolean) {
  const live = memory.get(path);
  if (live) {
    memory.delete(path);
    memory.set(path, live);
    return live;
  }
  try {
    await writes;
    const stored = await (await diskCache())?.match(cacheUrl(path));
    const entry = await stored?.json() as CacheEntry | undefined;
    if (current() && entry && Number.isFinite(entry.freshUntil) && Number.isFinite(entry.maxAge)) {
      persisted.add(entry);
      remember(path, entry);
      return entry;
    }
  } catch { /* Unavailable browser storage falls back to memory. */ }
}

function saveCache(path: string, entry: CacheEntry) {
  remember(path, entry);
  writes = writes.then(async () => {
    const cache = await diskCache();
    if (!cache) return;
    const key = cacheUrl(path);
    await cache.delete(key);
    await cache.put(key, Response.json(entry));
    persisted.add(entry);
    trimResponses();
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - cacheLimit))) await cache.delete(old);
  }).catch(() => {});
}

export function clearLyssnaCache() {
  cacheGeneration++;
  preloadAliases.clear();
  memory.clear();
  pending.clear();
  cooling.clear();
  refreshes.clear();
  appleCredits.clear();
  appleSearches.clear();
  pendingAuthors.clear();
  songwriters.clear();
  for (const upload of uploads.values()) window.clearTimeout(upload.retry);
  uploads.clear();
  writes = writes.then(async () => {
    await globalThis.caches?.delete(cacheName);
    disk = undefined;
  }).catch(() => {});
}

type Source = "lyssna" | "apple_music";
export const lyssnaAppleSource = "Apple Music";
function trackLyricsPath(trackId: string, isrc?: string, uncurated = false, duration = 0) {
  const local = trackId.startsWith("spotify:local:");
  const path = local ? `/v1/lyrics/isrc/${isrc}` : `/v1/lyrics/spotify/${trackId}`;
  const query = new URLSearchParams();
  if (!local && isrc) query.set("isrc", isrc);
  if (uncurated) {
    query.set("source", "lyssna");
    query.set("channel", "uncurated");
  }
  return withLength(query.size ? `${path}?${query}` : path, duration);
}

function validDuration(duration: number) {
  return duration >= 1_000 && duration <= 3_600_000;
}

// Apple files one recording on many albums, in versions of different lengths, and the API picks the version by
// the length of the track playing. Without it the API cannot tell which Apple lyrics fit, so every lookup sends it.
function withLength(path: string, duration: number) {
  if (!validDuration(duration)) return path;
  return `${path}${path.includes("?") ? "&" : "?"}duration_ms=${Math.round(duration)}`;
}

type LookupTrack = Pick<Track, "id" | "isrc" | "local">;
// The length of the track: the player's, else Spotify's metadata for it.
async function trackLength(track: LookupTrack, duration: number) {
  if (duration > 0 || track.local) return duration;
  return (await spotifyTrackMetadata(track.id).catch(() => undefined))?.duration_ms ?? 0;
}

export function revalidateLyssnaSong(trackId: string, isrc?: string, submitted?: SubmittedRevision) {
  const normalizedIsrc = normalizeIsrc(isrc) ?? trackIsrc.get(trackId);
  const local = trackId.startsWith("spotify:local:");
  if (local && !normalizedIsrc) return;
  // The address a lookup used depends on whether the ISRC was known then, so both are refreshed.
  const paths = new Set(songPaths.get(trackId));
  const route = trackLyricsPath(trackId, normalizedIsrc).split("?")[0];
  for (const path of pending.keys()) {
    if (path.split("?")[0] === route && !isAppleOnlyLookup(path)) paths.add(path);
  }
  for (const uncurated of [false, true]) {
    paths.add(trackLyricsPath(trackId, normalizedIsrc, uncurated));
    if (!local && normalizedIsrc) paths.add(trackLyricsPath(trackId, undefined, uncurated));
  }
  for (const path of paths) {
    pending.delete(path);
    cooling.delete(path);
    // Keep the validator and offline result while requesting the latest revision.
    refreshes.add(path);
  }
  for (const [alias, path] of preloadAliases) {
    if (paths.has(path)) preloadAliases.delete(alias);
  }
  while (refreshes.size > cacheLimit) refreshes.delete(refreshes.keys().next().value!);
  if (submitted && uuid.test(submitted.songId) && uuid.test(submitted.revision)) {
    // The playing track can acquire an ISRC or a different rounded duration
    // while the editor is open. Keep the revision across those URL changes.
    const upload: RecentUpload = { ...submitted, session: lyssnaSessionIdentity(), expires: Date.now() + 300_000,
      previous: new Set(), retries: 0 };
    if (submitted.base) upload.previous.add(submitted.base);
    const earlier = recentUpload(trackId);
    if (earlier) {
      window.clearTimeout(earlier.retry);
      if (earlier.songId === upload.songId) upload.previous.add(earlier.revision);
    }
    for (const path of paths) {
      const previous = memory.get(path)?.value;
      if (!previous || previous.song?.id !== upload.songId || path.split("?")[0] !== route || isAppleOnlyLookup(path)) continue;
      if (previous.revision_id && previous.revision_id !== submitted.revision) upload.previous.add(previous.revision_id);
      upload.preview ??= submittedView(upload, previous);
    }
    uploads.delete(trackId);
    uploads.set(trackId, upload);
    while (uploads.size > hotResponseLimit) uploads.delete(uploads.keys().next().value!);
    logDiagnostic("lyrics", "submission-refresh", { pending: !!upload.pending, preview: !!upload.preview, paths: paths.size });
  }
}

function recentUpload(trackId: string) {
  const upload = uploads.get(trackId);
  if (upload && (upload.expires <= Date.now() || upload.session !== lyssnaSessionIdentity())) {
    uploads.delete(trackId);
    return;
  }
  return upload;
}

// Only reuse an offset from this track's existing link to the very same song.
// The submitted file is transient. Only API responses go into Cache Storage.
function submittedView(upload: RecentUpload, previous?: LyricsView | null): LyricsView | undefined {
  if (!upload.ttml || !previous || previous.song?.id !== upload.songId || !Number.isFinite(previous.offset_ms)) return;
  return { song: { id: upload.songId }, revision_id: upload.revision, status: upload.pending ? "pending" : "approved",
    source: "lyssna", ttml: upload.ttml, offset_ms: previous.offset_ms, available: previous.available,
    contributors: previous.contributors, reviewers: previous.reviewers, credit: previous.credit };
}

export function submittedLyricsPreview(trackId: string, displayUncurated: boolean) {
  const upload = recentUpload(trackId);
  if (upload?.preview && (!upload.pending || displayUncurated)) return parseLyrics(upload.preview);
}

// A successful review is authoritative even while both lyric endpoints
// still serve the pending revision. Leave cached responses untouched.
export function applyRecentApproval(lyrics?: Lyrics): Lyrics | undefined {
  if (!lyrics) return;
  const credit = lyrics.lyssna;
  if (!credit?.pending || !credit.revisionId) return lyrics;
  for (const trackId of uploads.keys()) {
    const approval = recentUpload(trackId);
    if (approval && !approval.pending && approval.revision === credit.revisionId && approval.songId === credit.songId)
      return { ...lyrics, lyssna: { ...credit, pending: false } };
  }
  return lyrics;
}

function coolDown(path: string, retryAfter?: number) {
  cooling.set(path, Date.now() + Math.max(15_000, retryAfter ?? 0));
  if (cooling.size > cacheLimit) cooling.delete(cooling.keys().next().value!);
}

export function resumeLyssnaRequests() { cooling.clear(); }

let appleAllowanceResetsAt = 0;
let lookupSession: symbol | undefined;

function isAppleOnlyLookup(path: string) {
  return new URL(path, "https://api.lyssna.org").searchParams.get("source") === "apple_music";
}

function validAnswer(value: LyricsView) {
  // a recording a reviewer marked instrumental counts as synced and has no song
  if (value.instrumental === true && !value.song) return value.source === "lyssna" && !!normalizeIsrc(value.isrc);
  if (typeof value.ttml !== "string" || !Number.isFinite(value.offset_ms)) return false;
  if (value.source === "apple_music") return /^\d{1,15}$/.test(value.apple_id ?? "");
  return uuid.test(value.song?.id ?? "");
}

function isUncurated(value?: LyricsView | null) {
  return value?.status === "pending" || value?.status === "changes_requested";
}

async function lookup(path: string, current: () => boolean, revalidate: boolean, upload?: RecentUpload): Promise<LookupResult | undefined> {
  const cached = await readCache(path, current);
  if (!current()) return;
  const behind = upload && (cached?.value?.revision_id !== upload.revision || (!upload.pending && isUncurated(cached?.value)));
  if (behind) revalidate = true;
  // Older cached TTML can still match the server's ETag after reviewer credits are added.
  const refreshReviewers = !!cached?.value?.song && cached.value.source !== "apple_music" &&
    !cached.reviewersChecked && !Array.isArray(cached.value.reviewers);
  if (!revalidate && !refreshReviewers && cached && Date.now() < cached.freshUntil) {
    return { ...cached, checkedAt: cached.freshUntil - cached.maxAge * 1_000 };
  }
  const stale = cached && { value: cached.value ?? undefined, available: cached.available, gimmicks: cached.gimmicks };
  if (isAppleOnlyLookup(path) && Date.now() < appleAllowanceResetsAt) return stale;
  if (Date.now() < (cooling.get(path) ?? 0)) return stale;
  try {
    // Approval can change the status while the revision and its ETag stay the same.
    const refreshMetadata = refreshReviewers || isUncurated(cached?.value);
    const fresh = revalidate || refreshMetadata;
    const validator = refreshMetadata || behind ? undefined : cached?.etag;
    // A different revision must not reuse an edge response or its validator.
    const requestPath = behind ? path + (path.includes("?") ? "&" : "?") + `fresh=${upload.revision}-${upload.retries}` : path;
    const options = { etag: validator, revalidate: fresh, waitForInstall: true };
    const accessToken = await lyssnaAccess();
    if (!current()) return;
    let response = await lyssnaRequest(requestPath, { ...options, accessToken });
    if (!current()) return;
    if (accessToken && response?.status === 401) {
      const problem = await response.clone().json().catch(() => undefined) as { error?: string } | undefined;
      if (problem?.error === "unauthorized" && current()) {
        const renewed = await lyssnaAccess(accessToken);
        if (renewed && current()) response = await lyssnaRequest(requestPath, { ...options, accessToken: renewed });
      }
    }
    if (!current()) return;
    const etag = response?.headers.get("ETag") ?? (response?.status === 304 ? cached?.etag : undefined);
    const same = response?.status === 304 || (response?.ok && etag && validator === etag);
    const body = response && !same
      ? await response.json().catch(() => undefined) as LyricsResponse | undefined : undefined;
    if (!current()) return;
    const gimmicks = parseSongGimmicks(body?.gimmicks) ?? cached?.gimmicks;
    if (!response || response.status === 429 || response.status >= 500) {
      if (response?.status === 429 && (isAppleOnlyLookup(path) || body?.message?.includes("Apple Music lookups"))) {
        const retry = response.headers.get("Retry-After");
        if (body?.error === "daily_cap" && retry && /^\d+$/.test(retry))
          appleAllowanceResetsAt = Date.now() + Math.min(86_401, Number(retry)) * 1_000;
      }
      coolDown(path, retryAfterMs(response?.headers.get("Retry-After")));
      logDiagnostic("lyrics", "lookup-unavailable", { appleOnly: isAppleOnlyLookup(path), status: response?.status, stale: !!stale?.value });
      return gimmicks ? { ...stale, gimmicks } : stale;
    }
    if (response.status !== 304 && response.status !== 404 && !response.ok) {
      coolDown(path);
      return gimmicks ? { gimmicks } : undefined;
    }
    if (response.status === 304 && !cached) return;
    // A 200 with an explicit null source is a cacheable miss. A missing
    // source field alone is not enough to identify one.
    const legacyMiss = body?.error === "not_found" && body.available &&
      (response.status === 404 || response.status === 200);
    const uncuratedMiss = (body?.source === null || legacyMiss) &&
      new URL(path, "https://api.lyssna.org").searchParams.get("channel") === "uncurated";
    if (uncuratedMiss) {
      logDiagnostic("lyrics", "uncurated-miss", { level: "info", status: response.status });
    }
    const value = same ? cached!.value
      : response.status === 404 || body?.source === null || uncuratedMiss ? null : body;
    if (value === undefined || (value && !validAnswer(value))) return gimmicks ? { gimmicks } : undefined;
    const available = same ? cached?.available ?? cached?.value?.available : body?.available;
    const policy = response.headers.get("Cache-Control") ?? "";
    const maxAge = Number(/\bmax-age=(\d+)/i.exec(policy)?.[1] ??
      (response.status === 304 ? cached!.maxAge : 60));
    const age = Number(response.headers.get("Age") ?? 0) || 0;
    if (!/\bno-store\b/i.test(policy) && (!upload || value?.revision_id === upload.revision)) {
      saveCache(path, { value, available, gimmicks, maxAge, freshUntil: Date.now() + Math.max(0, maxAge - age) * 1_000, etag, reviewersChecked: true });
    }
    return { value, available, gimmicks, checkedAt: Date.now() - age * 1_000 };
  } catch {
    if (!current()) return;
    coolDown(path);
    return stale;
  }
}

function retrySubmission(trackId: string, upload: RecentUpload, fallback: boolean) {
  if (upload.retry !== undefined || upload.fallback || upload.retries >= submissionRetryDelays.length) return;
  const delay = submissionRetryDelays[upload.retries++];
  logDiagnostic("lyrics", "submission-refresh-retry", { delay, pending: !!upload.pending, fallback });
  upload.retry = window.setTimeout(() => {
    upload.retry = undefined;
    if (recentUpload(trackId) !== upload || upload.fallback) return;
    window.dispatchEvent(new CustomEvent(lyricsChanged, { detail: [trackId] }));
  }, delay);
}

async function lookupRefreshed(trackId: string, path: string, current: () => boolean, refresh: boolean, approval?: RecentUpload) {
  const answer = await lookup(path, current, refresh, approval);
  if (!current()) return;
  if (!approval || recentUpload(trackId) !== approval) return answer;
  const open = path.includes("channel=uncurated");
  const value = answer?.value;
  if (value?.song && value.song.id !== approval.songId) return answer;
  if (value?.revision_id === approval.revision) {
    if (approval.pending || !open) {
      approval.preview = undefined;
      approval.ttml = undefined;
      approval.fallback = { value, confirmedAt: Date.now() };
    }
    return answer;
  }
  // A real new pending edit can still be shown over the approved sync.
  if (open && !approval.pending) {
    if (value?.revision_id && approval.previous.has(value.revision_id)) return { ...answer, value: null };
    return answer;
  }
  const withFallback = () => {
    if (!current() || recentUpload(trackId) !== approval) return;
    const fallback = approval.fallback?.value ?? approval.preview ?? submittedView(approval, value);
    retrySubmission(trackId, approval, !!fallback);
    return fallback ? { ...answer, value: fallback } : answer;
  };
  if (approval.pending) {
    // After the pending endpoint caught up, a different response may be a
    // decision or another edit. Do not pin a withdrawn draft on screen.
    if ((approval.fallback && answer?.checkedAt && answer.checkedAt > approval.fallback.confirmedAt) ||
        (value?.revision_id && !approval.previous.has(value.revision_id) && isUncurated(value))) {
      uploads.delete(trackId);
      return answer;
    }
    return withFallback();
  }
  if (!refresh && approval.fallback && Date.now() - approval.fallback.confirmedAt < 60_000 &&
      (!value?.revision_id || approval.previous.has(value.revision_id))) return withFallback();

  // The track URL can still have an older response while approval purges the edge.
  // Confirm the current revision and its timing offset before using the approved file.
  const songPath = `/v1/songs/${approval.songId}`;
  try {
    const songReply = await lyssnaRequest(`${songPath}?fresh=${approval.revision}-${approval.retries}`, { revalidate: true });
    if (!songReply?.ok || !current()) return withFallback();
    const song = await songReply.json() as { current_revision_id?: string; links?: { platform: string; external_id: string; offset_ms: number }[] };
    if (!current() || recentUpload(trackId) !== approval) return;
    if (song.current_revision_id !== approval.revision) {
      if (!song.current_revision_id || approval.previous.has(song.current_revision_id)) return withFallback();
      uploads.delete(trackId);
      return answer;
    }
    const route = path.split("?")[0];
    const link = song.links?.find(({ platform, external_id }) =>
      (platform === "spotify" || platform === "isrc") && route === `/v1/lyrics/${platform}/${external_id}`);
    if (!link || !Number.isFinite(link.offset_ms) || !current()) return withFallback();
    const [file, credits] = await Promise.all([
      lyssnaRequest(`/v1/revisions/${approval.revision}/ttml`),
      lyssnaRequest(`${songPath}/contributors?fresh=${approval.revision}`, { revalidate: true }),
    ]);
    if (!file?.ok || !credits?.ok || !current()) return withFallback();
    const [ttml, contributors] = await Promise.all([file.text(), credits.json()]);
    if (!current() || !Array.isArray(contributors)) return withFallback();
    const previous = answer?.value;
    const confirmed: LyricsView = { song: { id: approval.songId }, revision_id: approval.revision,
      ttml, contributors, reviewers: previous?.song?.id === approval.songId ? previous.reviewers : undefined, offset_ms: link.offset_ms };
    approval.fallback = { value: confirmed, confirmedAt: Date.now() };
    approval.preview = undefined;
    approval.ttml = undefined;
    return { ...answer, value: confirmed };
  } catch {
    return withFallback();
  }
}

function read(trackId: string, path: string) {
  const account = lyssnaSessionIdentity();
  if (account !== lookupSession) {
    lookupSession = account;
    appleAllowanceResetsAt = 0;
    preloadAliases.clear();
    pending.clear();
    cooling.clear();
  }
  const existing = pending.get(path);
  if (existing) return existing;
  const recent = recentUpload(trackId);
  const upload = recent && !isAppleOnlyLookup(path) && (!recent.pending || path.includes("channel=uncurated")) ? recent : undefined;
  const preload = preloadAliases.get(path);
  if (preload && !upload && !refreshes.has(path) && !refreshes.has(preload)) {
    const loading = pending.get(preload);
    if (loading) return loading;
    if ((memory.get(preload)?.freshUntil ?? 0) > Date.now()) path = preload;
  }
  const generation = cacheGeneration;
  const refresh = refreshes.delete(path);
  const request: Promise<LookupResult | undefined> = lookupRefreshed(trackId, path, () =>
    cacheGeneration === generation && pending.get(path) === request && lyssnaSessionIdentity() === account, refresh, upload).finally(() => {
    if (pending.get(path) === request) pending.delete(path);
  });
  pending.set(path, request);
  return request;
}

async function readTrackPath(trackId: string, path: string) {
  const paths = songPaths.get(trackId) ?? new Set<string>();
  paths.add(path);
  if (paths.size > 10) paths.delete(paths.values().next().value!);
  songPaths.set(trackId, paths);
  if (songPaths.size > cacheLimit) songPaths.delete(songPaths.keys().next().value!);
  const previous = recentUpload(trackId);
  const answer = await read(trackId, path);
  // Revalidation can invalidate a lookup in flight. Join its replacement
  // instead of treating the cancelled request as a missing sync.
  const latest = recentUpload(trackId);
  if ((latest && latest !== previous) || (answer === undefined && (refreshes.has(path) || pending.has(path)))) return read(trackId, path);
  return answer;
}

async function searchAppleSong(track: Track, duration: number) {
  const artistName = track.artist || track.artistLinks?.[0]?.name || track.artists;
  const normalized = (text?: string) => text?.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
  const title = normalized(track.title);
  const artist = normalized(artistName);
  if (!title || !artist || !(duration > 0)) return null;
  const url = new URL("https://itunes.apple.com/search");
  url.search = new URLSearchParams({ term: `${track.title} ${artistName}`, media: "music", entity: "song", limit: "10" }).toString();
  // Duration affects matching, not the search. Share the same response across
  // player, captions and creator even when their reported lengths differ.
  let entry = appleSearches.get(url.href);
  if (!entry || entry.expires <= Date.now()) {
    if (Date.now() < appleSearchRetryAt) return;
    appleSearchRetryAt = Date.now() + 4_000;
    const request = { expires: Infinity, result: load().then(result => {
      request.expires = Date.now() + (result ? 30 : 10) * 60_000;
      return result;
    }) };
    appleSearches.set(url.href, request);
    if (appleSearches.size > cacheLimit) appleSearches.delete(appleSearches.keys().next().value!);
    entry = request;
  }
  const results = await entry.result;
  if (!results) return;
  return results
    .filter(song => Number.isSafeInteger(song?.trackId) && song.trackId > 0 &&
      normalized(song.trackName) === title && ` ${normalized(song.artistName)} `.includes(` ${artist} `) &&
      Math.abs(song.trackTimeMillis - duration) <= 2_000)
    .sort((a, b) => Math.abs(a.trackTimeMillis - duration) - Math.abs(b.trackTimeMillis - duration))[0]?.trackId ?? null;

  async function load() {
    try {
      const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(4_000) });
      if (response.status === 429 || response.status === 503) {
        const wait = retryAfterMs(response.headers.get("Retry-After")) ?? 0;
        appleSearchRetryAt = Date.now() + Math.max(5 * 60_000, wait);
      }
      if (!response.ok) return;
      const { results } = await response.json() as { results?: AppleSong[] };
      if (Array.isArray(results)) return results;
    } catch {
      // A rate-limit page without CORS headers reaches the plugin as a fetch failure.
      appleSearchRetryAt = Math.max(appleSearchRetryAt, Date.now() + 5 * 60_000);
    }
  }
}

async function trackCode(track: LookupTrack, lookupIsrc: Host["lookupIsrc"]) {
  const isrc = normalizeIsrc(track.isrc) ?? (track.local ? undefined : trackIsrc.get(track.id))
    ?? normalizeIsrc(await lookupIsrc(track.id).catch(() => undefined));
  if (isrc) {
    trackIsrc.set(track.id, isrc);
    if (trackIsrc.size > cacheLimit) trackIsrc.delete(trackIsrc.keys().next().value!);
  }
  return isrc;
}

type ReportGimmicks = (gimmicks: SongGimmicks) => void;

let seasonalCalendar: { result: Promise<SongGimmicks | undefined>; expires: number } | undefined;

export function seasonalRefreshTime() {
  return seasonalCalendar?.expires ?? 0;
}

export function readSeasonalCalendar() {
  if (seasonalCalendar && seasonalCalendar.expires > Date.now()) return seasonalCalendar.result;
  // Share one request across lyrics windows, local files and settings.
  const entry = { expires: Infinity, result: load() };
  seasonalCalendar = entry;
  return entry.result;

  async function load() {
    let refresh = Date.now() + 300_000;
    try {
      const response = await lyssnaRequest("/v1/gimmicks", { waitForInstall: true });
      if (!response?.ok) return knownCalendar();
      const body = await response.json() as { gimmicks?: { name?: string; per_song?: boolean }[] };
      if (!Array.isArray(body.gimmicks)) return knownCalendar();
      const state = body.gimmicks.find(item => item?.name === "new_year" && item.per_song === false);
      const winter = body.gimmicks.find(item => item?.name === "winter");
      const calendar = parseSongGimmicks({ new_year: state, winter });
      const event = calendar?.new_year;
      if (event) {
        const now = Date.now();
        if (localGimmickTime(event.starts) > now + 86_400_000) refresh = now + 3_600_000;
        for (const date of [event.starts, event.ends]) {
          for (const edge of [localGimmickTime(date), Date.parse(date + "Z")]) {
            if (edge > now) refresh = Math.min(refresh, edge);
          }
        }
      }
      rememberCalendar(calendar);
      return calendar;
    } catch { return knownCalendar(); }
    finally { entry.expires = refresh; }
  }
}

type AppleHint = { isrc: string; timing: NonNullable<Lyrics["available"]>["apple_music"]; checkedAt?: number };

async function readAppleLyrics(track: Track, isrc: string | undefined, duration: number, onGimmicks?: ReportGimmicks,
  hint?: AppleHint, allowSearch?: () => boolean) {
  // A known recording and duration are enough for the first lookup. Only
  // wait for Spotify's alternate recording IDs if the primary one misses.
  let length = duration;
  let missedIsrc: string | undefined;
  if (isrc && duration > 0) {
    const lyrics = await byId("isrc", isrc);
    if (lyrics !== null) return lyrics;
    missedIsrc = isrc;
  }
  const metadata = track.local ? undefined : await spotifyTrackMetadata(track.id);
  if (!(duration > 0)) length = metadata?.duration_ms ?? 0;
  const codes = [...new Set([isrc, ...(metadata?.isrcs ?? [])].filter((code): code is string => !!code))].slice(0, 4);
  if (!codes.length && !track.local) {
    const response = await lyssnaRequest(`/v1/tracks/spotify/${track.id}`).catch(() => undefined);
    if (response?.ok) {
      const body = await response.json().catch(() => undefined) as { isrcs?: string[] } | undefined;
      const additional = Array.isArray(body?.isrcs) ? body.isrcs : [];
      for (const code of new Set(additional.map(normalizeIsrc))) {
        if (code) codes.push(code);
        if (codes.length === 4) break;
      }
    }
  }
  async function byId(platform: "isrc" | "apple_music", id: string) {
    const path = withLength(`/v1/lyrics/${platform}/${id}?source=apple_music`, length);
    // The combined route and the Apple file have independent cache lifetimes.
    // A negative hint must not hide a fresh file or an in-flight lookup.
    if (platform === "isrc" && hint?.isrc === id && hint.timing && !pending.has(path) && !refreshes.has(path)) {
      const active = lyssnaSessionIdentity();
      const generation = cacheGeneration;
      const current = () => generation === cacheGeneration && active === lyssnaSessionIdentity();
      const cached = await readCache(path, current);
      if (!current()) return;
      if (!pending.has(path) && !refreshes.has(path)) {
        if (hint.timing === "none" && (!cached?.value || cached.freshUntil <= Date.now())) {
          logDiagnostic("lyrics", "apple-hint-miss");
          return null;
        }
        if (cached && hint.checkedAt && hint.checkedAt > cached.freshUntil - cached.maxAge * 1_000 &&
          hint.timing !== "none" && (!cached.value ||
          (hint.timing === "word" && cached.value.timing_kind !== "word") ||
          (hint.timing === "line" && cached.value.timing_kind === "static"))) {
          logDiagnostic("lyrics", "apple-cache-conflict", { advertised: hint.timing, cached: cached.value?.timing_kind ?? "none" });
          refreshes.add(path);
        }
      }
    }
    const answer = await readTrackPath(track.id, path);
    if (answer?.gimmicks) onGimmicks?.(answer.gimmicks);
    const value = answer?.value;
    if (value?.source === "apple_music") return parseLyrics(value, platform === "isrc" ? id : undefined, length);
    return value === undefined ? undefined : null;
  }
  for (const code of codes) {
    if (code === missedIsrc) continue;
    const lyrics = await byId("isrc", code);
    if (lyrics !== null) return lyrics;
  }
  if (track.local || allowSearch?.() === false) return null;
  const appleId = await searchAppleSong(track, length);
  if (appleId == null) return appleId;
  return byId("apple_music", String(appleId));
}

// A definitive miss is null. An unavailable lookup is undefined.
export async function readLyssnaLyrics(track: Track, lookupIsrc: Host["lookupIsrc"], source: Source = "lyssna", duration = 0,
  { onGimmicks, uncurated = false, appleHint, allowSearch }: {
    onGimmicks?: ReportGimmicks; uncurated?: boolean; appleHint?: AppleHint; allowSearch?: () => boolean;
  } = {}): Promise<Lyrics | null | undefined> {
  if (!track.local && !/^[A-Za-z0-9]{22}$/.test(track.id)) return;
  const isrc = await trackCode(track, lookupIsrc);
  if (track.local && !isrc) {
    if (onGimmicks) void readSeasonalCalendar().then(calendar => { if (calendar) onGimmicks(calendar); });
    return null;
  }
  if (source === "apple_music") return readAppleLyrics(track, isrc, duration, onGimmicks, appleHint, allowSearch);
  const length = await trackLength(track, duration);
  const answer = await readTrackPath(track.id, trackLyricsPath(track.id, isrc, uncurated, length));
  if (answer?.gimmicks) onGimmicks?.(answer.gimmicks);
  const value = answer?.value;
  if (!value) return value;
  if (value.source !== "apple_music") return parseLyrics(value);
}

// Keep the TTML in the bounded response cache and parse only if this song plays.
export async function preloadLyssnaTrack(track: LookupTrack, lookupIsrc: Host["lookupIsrc"], duration: number,
  uncurated: boolean, current: () => boolean) {
  if (track.local || !/^[A-Za-z0-9]{22}$/.test(track.id)) return;
  const isrc = await trackCode(track, lookupIsrc);
  const length = await trackLength(track, duration);
  if (!current() || !validDuration(length)) return;
  // Two queued songs, each with two duration aliases for both review modes.
  while (preloadAliases.size > 4) preloadAliases.delete(preloadAliases.keys().next().value!);
  await Promise.all((uncurated ? [false, true] : [false]).map(open => {
    const path = trackLyricsPath(track.id, isrc, open, length);
    const request = readTrackPath(track.id, path);
    // Spotify's queue and player can round the same duration 1 ms apart.
    // Match only this preload, keeping the recording and channel in the key.
    for (const adjacent of [Math.round(length) - 1, Math.round(length) + 1]) {
      if (validDuration(adjacent))
        preloadAliases.set(trackLyricsPath(track.id, isrc, open, adjacent), path);
    }
    return request;
  }));
}

export async function readLyssnaTrack(track: Track, lookupIsrc: Host["lookupIsrc"], duration: number,
  onGimmicks?: ReportGimmicks):
  Promise<{ community?: Lyrics | null; apple?: Lyrics; appleHint?: AppleHint }> {
  if (!track.local && !/^[A-Za-z0-9]{22}$/.test(track.id)) return {};
  const isrc = await trackCode(track, lookupIsrc);
  if (track.local && !isrc) {
    if (onGimmicks) void readSeasonalCalendar().then(calendar => { if (calendar) onGimmicks(calendar); });
    return { community: null };
  }
  const length = await trackLength(track, duration);
  const answer = await readTrackPath(track.id, trackLyricsPath(track.id, isrc, false, length));
  if (answer?.gimmicks) onGimmicks?.(answer.gimmicks);
  const value = answer?.value;
  if (value === undefined) return {};
  if (!value || value.source !== "apple_music") return {
    community: value ? await parseLyrics(value) : null,
    appleHint: isrc ? { isrc, timing: answer?.available?.apple_music, checkedAt: answer?.checkedAt } : undefined,
  };
  const apple = await parseLyrics(value, isrc, length);
  return { community: null, apple: apple ?? undefined };
}

async function parseLyrics(value: LyricsView, isrc?: string, duration?: number): Promise<Lyrics | null> {
  const previous = parsed.get(value);
  if (previous && previous.isrc === isrc && previous.duration === duration) {
    const live = previous.lyrics.deref();
    if (live) return live;
  }
  const apple = value.source === "apple_music";
  const sourceName = apple ? lyssnaAppleSource : "Lyssna";
  const creditText = typeof value.credit?.text === "string" ? value.credit.text.trim() : undefined;
  const credit = apple ? creditText?.replace(/Apple Music(?:\s+\(via Lyssna\)|\s+via Lyssna)/i, sourceName) : creditText;
  const attribution = value.song && {
    songId: value.song.id,
    revisionId: value.revision_id,
    pending: isUncurated(value),
    contributors: Array.isArray(value.contributors) ? value.contributors : [],
    reviewers: !apple && Array.isArray(value.reviewers) ? value.reviewers : [],
  };
  if ((value.instrumental || value.song?.instrumental) && !value.ttml?.trim()) {
    const result: Lyrics = { source: "Lyssna", credit, lyssna: attribution, available: value.available,
      lines: [], synced: false, instrumental: true };
    parsed.set(value, { isrc, duration, lyrics: new WeakRef(result) });
    return result;
  }
  let lyrics: Lyrics;
  try { lyrics = parseLocalTtml(value.ttml, duration); }
  catch {
    logDiagnostic("lyrics", "source-parse-rejected", { apple, timing: value.timing_kind });
    return null;
  }
  if (!lyrics.lines.length) return null;
  const hash = apple && value.timing_kind === "word" && value.apple_id && isrc
    ? await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.ttml))
    : undefined;
  const appleOriginal: Lyrics["appleOriginal"] = hash && value.apple_id && isrc ? {
    apple_id: value.apple_id, isrc, timing_kind: "word",
    sha256: Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  } : undefined;
  const offset = value.offset_ms;
  const result: Lyrics = {
    ...lyrics, source: sourceName, credit, appleOriginal, available: value.available,
    ...(apple && value.timing_kind && { timing_kind: value.timing_kind }),
    synced: value.timing_kind !== "static" && lyrics.synced,
    lines: offset ? lyrics.lines.map((line) => shiftLine(line, offset)) : lyrics.lines,
    offset_ms: offset || undefined,
    lyssna: attribution,
    external: apple && value.apple_id ? { source: "apple_music", id: value.apple_id } : undefined,
  };
  parsed.set(value, { isrc, duration, lyrics: new WeakRef(result) });
  return result;
}

function shiftLine(line: Line, by: number): Line {
  const word = <T extends { start_ms: number; end_ms: number }>(entry: T) =>
    ({ ...entry, start_ms: entry.start_ms + by, end_ms: entry.end_ms + by });
  return {
    ...word(line), words: line.words.map(word),
    romanization_words: line.romanization_words?.map(word),
    translation_words: line.translation_words?.map(word),
    reading: line.reading && shiftLine(line.reading, by),
  };
}

/** The lyrics as their file times them, without a link's offset. */
export function withoutLinkOffset(lyrics: Lyrics): Lyrics {
  const offset = lyrics.offset_ms;
  return offset ? { ...lyrics, lines: lyrics.lines.map((line) => shiftLine(line, -offset)), offset_ms: undefined } : lyrics;
}

export async function markLyssnaInstrumental(track: Track, host: Host) {
  if (!/^[A-Za-z0-9]{22}$/.test(track.id)) throw new Error("Only Spotify tracks can be marked instrumental.");
  const isrc = await trackCode(track, host.lookupIsrc);
  if (!isrc) throw new Error("Spotify doesn’t have an ISRC for this recording.");
  const metadata = await spotifyTrackMetadata(track.id).catch(() => undefined);
  const isrcs = [...new Set([isrc, ...(metadata?.isrcs ?? [])])];
  const response = await lyssnaAccountRequest("/v1/submissions", {
    instrumental: true, extra_isrcs: isrcs, title: track.title, album: track.album,
    artists: track.artistLinks?.map(artist => artist.name) ?? [track.artists || track.artist].filter(Boolean),
    links: [{ platform: "isrc", external_id: isrc }, { platform: "spotify", external_id: track.id }],
  });
  if (!hasLyssnaSession() || response?.status === 401) throw new Error("Sign in to Lyssna in Settings.");
  if (response?.status === 403) throw new Error("Your Lyssna account can’t mark recordings instrumental.");
  if (!response?.ok) throw new Error("Couldn’t update this recording’s instrumental status.");
  const result = await response.json() as { status?: string };
  if (result.status === "pending") return "Sent to Lyssna for review as instrumental.";
  revalidateLyssnaSong(track.id, isrc);
  window.dispatchEvent(new CustomEvent(lyricsChanged, { detail: [track.id] }));
  return "Marked instrumental on Lyssna.";
}

export async function requestLyssnaLyrics(track: Pick<Track, "id">) {
  if (!/^[A-Za-z0-9]{22}$/.test(track.id)) throw new Error("Only Spotify songs can be requested.");
  const path = `/v1/tracks/spotify/${track.id}/request`;
  const response = hasLyssnaSession() ? await lyssnaAccountRequest(path, {})
    : await lyssnaRequest(path, { body: {}, waitForInstall: true });
  const result = await response?.json().catch(() => undefined) as { requests?: number; error?: string } | undefined;
  if (result?.error === "has_lyrics") throw new Error("This song already has lyrics on Lyssna.");
  if (result?.error === "instrumental") throw new Error("Lyssna has this song marked instrumental.");
  if (!response?.ok || !Number.isSafeInteger(result?.requests)) throw new Error("Couldn’t request lyrics. Try again later.");
  return result!.requests!;
}
