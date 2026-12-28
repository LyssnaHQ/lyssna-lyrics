import { playlistTracks, submissionHistory, type Contribution } from "./contribution-order";
import type { ReviewLink, ReviewSubmission } from "./creator/review-api";
import { submittedTrack } from "./creator/submission-feedback";
import { lyssnaAccountRequest } from "./lyssna-account";
import { catalogueId } from "./spotify-song";
import type { Kind, Preferences } from "./submission-playlist";

export const withReviews = (kind: Kind) => kind === "reviewed" || kind === "combined";
export const minimumShare = (kind: Kind) => kind === "submissions" ? 30 : 10;

const accountGet = (account: string, path: string) => lyssnaAccountRequest(path, undefined, undefined, account);

const spotifyId = (links?: ReviewLink[]) => links?.find(link =>
  link.platform === "spotify" && catalogueId.test(link.external_id))?.external_id;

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
    const response = await accountGet(account, "/v1/songs/" + encodeURIComponent(song.song_id));
    if (response?.status === 404) continue;
    if (!response?.ok) throw new Error("Couldn't resolve playlist songs. Refresh again later.");
    song.spotify_id = spotifyId((await response.json()).links);
  }
}

async function mergeSubmittedSongs(account: string, prefs: Preferences, guard: () => void, existing: ReadonlyMap<string, Contribution>,
  excludedTracks: Set<string>) {
  const history = new Map<string, ReviewSubmission>();
  // Older servers cap the first page or ignore offset. The first page keeps
  // its latest duplicate, but later pages cannot replace newer choices.
  let firstSize = 0;
  for (let offset = 0; offset < 100_000; offset += 200) {
    guard();
    const path = "/v1/me/submissions?limit=200" + (offset ? "&offset=" + offset : "");
    const response = await accountGet(account, path);
    if (offset && (response?.status === 400 || response?.status === 422)) break;
    if (!response?.ok) throw new Error(offset ? "Couldn't load older submissions. Playlist unchanged."
      : "Couldn't load your submissions. Playlist unchanged.");
    const page: ReviewSubmission[] = await response.json();
    if (!Array.isArray(page) || page.some(row => !row.id || !row.song_id || row.submitter_id !== account))
      throw new Error("Invalid submission history. Playlist unchanged.");
    if (!offset) firstSize = page.length;
    const count = history.size;
    for (const row of page) if (!offset || !history.has(row.id)) history.set(row.id, row);
    if (firstSize !== 200 || page.length < 200 || count === history.size) break;
  }
  // Recheck previously linked submissions outside the available history.
  for (const [id, uri] of Object.entries(prefs.pendingTracks ?? {})) {
    let row = history.get(id);
    if (!row && firstSize >= 200) {
      guard();
      const detail = await accountGet(account, "/v1/submissions/" + encodeURIComponent(id));
      if (detail?.ok) {
        row = await detail.json() as ReviewSubmission;
        if (row.id !== id || row.submitter_id !== account) throw new Error("Invalid submission details.");
        history.set(id, row);
      } else if (detail?.status !== 404) throw new Error("Couldn't check an older submission. Playlist unchanged.");
    }
    if (row && ["rejected", "withdrawn", "replaced", "cancelled"].includes(row.status)) excludedTracks.add(uri);
  }
  // Contributions identify the song, whose default Spotify link may be a
  // different release. Retain approved choices past the 200-row window.
  const approved = new Map(Object.entries(prefs.approvedTracks ?? {}));
  const newest = submissionHistory(history.values());
  for (const { row, time } of newest) {
    if (row.status !== "approved") continue;
    const previous = approved.get(row.song_id);
    // Older choices cannot replace the saved release. Preserve the original
    // last-wins behavior on ties and ignore invalid dates when comparing.
    if (previous && !(Date.parse(previous.submittedAt) <= time)) continue;
    const id = submittedTrack(account, row) ?? spotifyId(row.proposed_links);
    if (id) approved.set(row.song_id, { id, submittedAt: row.submitted_at });
  }
  prefs.approvedTracks = Object.fromEntries(approved);
  const pending = new Map<string, Contribution>();
  const pendingLinks = new Map<string, string>();
  for (const { row } of newest) {
    if (row.status !== "pending" && row.status !== "changes_requested") continue;
    const id = row.song_id;
    const linked = existing.get(id);
    const excludeMinor = linked && !prefs.includeMinor && linked.share < minimumShare("submissions");
    // Only minor contributions need every past link for cleanup.
    if (!excludeMinor && pendingLinks.has(id)) continue;
    const proposed = submittedTrack(account, row) ?? spotifyId(row.proposed_links);
    if (proposed && !pendingLinks.has(id)) pendingLinks.set(id, proposed);
    if (linked) {
      // Earlier builds could add a pending edit under a different proposed track.
      if (proposed && excludeMinor)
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
  // Only copy rows whose selected release differs from the shared read.
  const songs: Contribution[] = [];
  for (const song of existing.values()) {
    const id = pendingLinks.get(song.song_id) ?? approved.get(song.song_id)?.id;
    songs.push(id != null && id !== song.spotify_id ? { ...song, spotify_id: id } : song);
  }
  for (const song of pending.values()) songs.push(song);
  return songs;
}

async function loadContributions(account: string, guard: () => void) {
  const songs = new Map<string, Contribution>();
  for (;;) {
    guard();
    const path = `/v1/users/${encodeURIComponent(account)}/contributions?limit=200&offset=${songs.size}`;
    const response = await accountGet(account, path);
    if (!response?.ok) throw new Error("Couldn't load your Lyssna contributions. Try again later.");
    const page: Contribution[] = await response.json();
    if (!Array.isArray(page)) throw new Error("Invalid Lyssna contribution list.");
    for (const song of page) {
      if (!song.song_id || songs.has(song.song_id) || !Number.isFinite(song.share))
        throw new Error("Contribution list changed while loading. Refresh again.");
      songs.set(song.song_id, song);
    }
    if (page.length < 200) break;
  }
  return songs;
}

// An approval can refresh two linked playlists at once. Share the in-flight
// read, but always get fresh data on the next refresh.
function sharedRead(load: typeof loadContributions) {
  const pending = new Map<string, ReturnType<typeof load>>();
  return (account: string, guard: () => void) => {
    const active = pending.get(account);
    if (active) return active;
    const request = load(account, guard).finally(() => pending.delete(account));
    pending.set(account, request);
    return request;
  };
}
const readContributions = sharedRead(loadContributions);
const readReviews = sharedRead(reviewedSongs);

export async function contributions(account: string, prefs: Preferences, kind: Kind, guard: () => void) {
  const approved = kind === "reviewed" ? new Map<string, Contribution>() : await readContributions(account, guard);
  const eligible: Contribution[] = [];
  const threshold = minimumShare(kind);
  const minor = (song: Contribution) => song.share < threshold;
  const excludedTracks = new Set<string>();
  // A pending edit can supply a Spotify link, but only approved credit counts.
  // Keep this merge local because other playlist types share the same API read.
  const songs = kind === "submissions"
    ? await mergeSubmittedSongs(account, prefs, guard, approved, excludedTracks)
    : approved.values();
  let excluded = 0;
  const reviews = withReviews(kind) ? await readReviews(account, guard) : undefined;
  for (const song of songs) {
    if (kind !== "submissions" && song.original) continue;
    if (!prefs.includeMinor && minor(song)) {
      if (!reviews?.has(song.song_id)) excluded++;
      if (song.spotify_id) excludedTracks.add("spotify:track:" + song.spotify_id);
      continue;
    }
    const review = reviews?.get(song.song_id);
    if (review) {
      const newer = review.approved_at && (!song.approved_at || Date.parse(review.approved_at) > Date.parse(song.approved_at));
      eligible.push(song.spotify_id && !newer ? song : {
        ...song, spotify_id: song.spotify_id || review.spotify_id, approved_at: newer ? review.approved_at : song.approved_at,
      });
    } else eligible.push(song);
  }
  const filter = eligible.some(song => song.spotify_id && minor(song)) ? "Includes minor contributions" : "";
  // Keep reviews in API order, skipping only those merged above. Both maps
  // can still be in use by another refresh on this account.
  if (reviews) for (const review of reviews.values()) {
    const song = approved.get(review.song_id);
    if (!song || song.original || (!prefs.includeMinor && minor(song))) eligible.push(review);
  }
  return { ...playlistTracks(eligible, prefs.order), filter, excluded, excludedTracks };
}
