import { assistRequest } from "../assist-request";
import type { Host, TtmlTrack } from "../host";
import { hasLyssnaSession } from "../lyssna-account";
import { lyssnaResponseError } from "../lyssna-api";
import { normalizeIsrc } from "../spotify-track-metadata";
import { spotifySongKey } from "../spotify-song";
import type { Line, Lyrics } from "./types";

export type ReviewLane = "priority" | "backlog";
export type ReviewAction = "approve" | "reject" | "request-changes";
export type RejectReason =
  "low_effort" | "wrong_song" | "duplicate" | "spam" | "other";

export const REJECT_REASONS: [RejectReason, string][] = [
  ["low_effort", "Low effort"],
  ["wrong_song", "Wrong song"],
  ["duplicate", "Duplicate"],
  ["spam", "Spam"],
  ["other", "Other"],
];
export const GRADES: [1 | 2 | 3, string][] = [
  [3, "Clean"],
  [2, "Minor fixes"],
  [1, "Heavy fixes"],
];

export interface ReviewLink {
  platform: string;
  external_id: string;
}

export interface LockHolder {
  id: string;
  username: string;
  avatar_url?: string;
}

/** The reviewer working on an open submission. */
export interface ReviewLock {
  submission_id: string;
  user: LockHolder;
  taken_at: string;
  expires_at: string;
}

export interface ReviewLockState {
  lock: ReviewLock | null;
  ours: boolean;
  can_take_over: boolean;
}

export interface ReviewSubmission {
  id: string;
  song_id: string;
  song_title: string;
  kind: "new" | "edit";
  instrumental?: boolean;
  base_revision_id?: string;
  head_revision_id?: string;
  submitter_id: string;
  submitter_name?: string;
  submitter_tier: number;
  status: string;
  proposed_links: ReviewLink[];
  major_rewrite: boolean;
  light_review: boolean;
  priority: boolean;
  priority_at?: string;
  submitted_at: string;
  decided_by?: string;
  decided_at?: string;
  last_activity_at?: string;
  decision_note?: string;
  quality_grade?: number;
  head_score: number;
  head_votes: number;
  client?: { kind: "web" | "app" | "unknown"; name?: string; first_party: boolean };
  review_lock?: ReviewLock;
}

export interface ReviewComment {
  id: string;
  author_id: string;
  author_name?: string;
  avatar_url?: string | null;
  body: string;
  created_at: string;
}

export type ReviewTimelineEvent = {
  revision_id?: string; version?: number; restored_version?: number; restored_lines?: number;
  kind: string; comment_id?: string; actor_id?: string; actor_name?: string; avatar_url?: string; note?: string; at: string;
};

export function timelineComments(events: ReviewTimelineEvent[]): ReviewComment[] {
  return events.flatMap(event => event.kind === "comment" && event.comment_id && event.note ? [{
    id: event.comment_id, author_id: event.actor_id ?? "", author_name: event.actor_name,
    avatar_url: event.avatar_url ?? null, body: event.note, created_at: event.at,
  }] : []);
}

export const isReviewDecision = (event: ReviewTimelineEvent) =>
  event.kind === "changes_requested" || event.kind === "approved" || event.kind === "rejected";

export const isReviewerActivity = (event: ReviewTimelineEvent) =>
  event.kind === "comment" || event.kind === "edited" || isReviewDecision(event);

interface ReviewSong {
  id: string;
  title: string;
  artists?: string[];
  cover_url?: string;
  links?: ReviewLink[];
  current_revision_id?: string;
}

async function request(path: string, body?: object, accountId?: string, method?: "DELETE" | "PUT") {
  const response = await assistRequest(path, body, method, accountId, true);
  if (response?.ok) return response;
  const problem = await response?.json().catch(() => undefined) as { error?: string; message?: string } | undefined;
  if (!hasLyssnaSession() || response?.status === 401) {
    throw new Error("Open Account beside the Lyssna Settings search and sign in to review lyrics.");
  }
  if (problem?.error === "insufficient_scope") {
    throw new Error("Open Account beside the Lyssna Settings search and choose Connect staff access to use the review queue.");
  }
  if (problem?.error === "takeover_banned") throw new Error("An admin has barred your account from taking over reviews.");
  if (problem?.error === "format_check_failed") throw new Error("Open Check formatting in TTML Creator to resolve or dispute the flagged lyrics before approval.");
  if (response?.status === 403 && (!problem?.error || problem.error === "forbidden")) {
    throw new Error("Your Lyssna account can’t review this submission (HTTP 403).");
  }
  if (response && (response.status === 429 || response.status >= 500 || response.status === 403)) {
    throw await lyssnaResponseError(response, "complete the review request", problem?.error);
  }
  throw new Error(problem?.message || "Lyssna is temporarily unavailable. Try again later.");
}

const get = async <T>(path: string, accountId?: string): Promise<T> => (await request(path, undefined, accountId)).json();
const post = async <T>(path: string, body: object): Promise<T> => (await request(path, body)).json();
const segment = (value: string) => encodeURIComponent(value);

export const reviewQueue = (lane: ReviewLane, limit = 50) =>
  get<ReviewSubmission[]>(`/v1/queue?lane=${lane}&limit=${limit}`);

export const pendingReviews = (accountId: string, offset: number, limit: number) =>
  get<ReviewSubmission[]>(`/v1/submissions?status=pending&limit=${limit}&offset=${offset}`, accountId);

const decisionLabels = new Map([
  ["approved", "Approved"],
  ["rejected", "Rejected"],
  ["changes_requested", "Changes requested"],
  ["reverted", "Reverted"],
]);

export const reviewDecisionLabel = (status: string) => decisionLabels.get(status);

export const isSelfApprovedSubmission = (submission: ReviewSubmission) =>
  submission.status === "approved" && submission.decided_by === submission.submitter_id;

export async function reviewHistory(offset: number, limit: number) {
  const maxOffset = 100_000; // The submissions API caps the offset here.
  const submissions = await get<ReviewSubmission[]>(`/v1/submissions?status=all&limit=${limit}&offset=${offset}`);
  return {
    items: submissions.filter(submission => reviewDecisionLabel(submission.status)),
    nextOffset: submissions.length === limit && offset < maxOffset ? Math.min(offset + limit, maxOffset) : undefined,
  };
}

export const reviewSubmission = (id: string, accountId?: string) =>
  get<ReviewSubmission>(`/v1/submissions/${segment(id)}`, accountId);

/** Takes a submission's review lock, or with takeover moves it from the reviewer holding it. */
export const takeReviewLock = (id: string, takeover = false) =>
  post<ReviewLockState>(`/v1/submissions/${segment(id)}/review-lock`, { takeover });
export async function releaseReviewLock(id: string) {
  await request(`/v1/submissions/${segment(id)}/review-lock`, undefined, undefined, "DELETE");
}
export const reviewComments = (id: string) =>
  get<ReviewComment[]>(`/v1/submissions/${segment(id)}/comments`);
export const reviewTimeline = async (id: string, accountId?: string) =>
  (await get<{ events: ReviewTimelineEvent[] }>(`/v1/submissions/${segment(id)}/timeline`, accountId)).events;
export const reviewVersions = (events: ReviewTimelineEvent[]) =>
  events.filter((event): event is ReviewTimelineEvent & { version: number; revision_id: string } =>
    !!event.revision_id && !!event.version).sort((a, b) => b.version - a.version);
export const addReviewComment = (id: string, body: string) =>
  post<ReviewComment>(`/v1/submissions/${segment(id)}/comments`, { body });
export const revisionTtml = async (id: string) =>
  (await request(`/v1/revisions/${segment(id)}/ttml`)).text();
export const reviewApproved = "lyssna:review-approved";
export const decideReview = (
  id: string,
  action: ReviewAction,
  decision: { grade?: number; reason?: RejectReason; note?: string },
  accountId: string,
) => request(`/v1/submissions/${segment(id)}/${action}`, decision, accountId)
  .then(response => response.json() as Promise<ReviewSubmission>)
  .then(result => {
    if (action === "approve" && !result.instrumental && result.submitter_id !== accountId)
      window.dispatchEvent(new CustomEvent(reviewApproved, { detail: accountId }));
    return result;
  });

export async function submitReviewEdit(id: string, ttml: string, accountId: string, format?: import("./format-check").FormatOptions, assist?: import("./assist").AssistHints): Promise<ReviewSubmission> {
  return (await request(`/v1/submissions/${segment(id)}/ttml`, { ttml, assist, ...format }, accountId, "PUT")).json();
}

export type RestoreLine = { op: "replace"; line: number; from: number }
  | { op: "insert"; after: number; from: number }
  | { op: "remove"; line: number };

export async function restoreReviewLine(submission: ReviewSubmission, from: string, op: RestoreLine,
  accountId: string): Promise<ReviewSubmission> {
  return (await request(`/v1/submissions/${segment(submission.id)}/restore-lines`, {
    head_revision_id: submission.head_revision_id, from_revision_id: from, ops: [op],
  }, accountId)).json();
}

// Desktop submissions can identify the recording solely by ISRC. Spotify
// search is ranked, so verify the recording code before using any result.
async function findRecording(host: Host, isrc: string) {
  const query = "isrc:" + isrc;
  const checked = new Set<string>();
  for (const search of [host.searchTrackSuggestions, host.searchTracks]) {
    const results = await search(query).catch(() => []);
    const matches = await Promise.all(results.map(async track => {
      const id = spotifySongKey(track.uri);
      if (!id || !track.uri.startsWith("spotify:track:") || checked.has(id)) return;
      const code = await host.lookupIsrc(id, track.external_ids?.isrc).catch(() => undefined);
      if (code) checked.add(id);
      return code === isrc ? id : undefined;
    }));
    const ids = matches.filter((id): id is string => !!id);
    if (ids.length === 1) return ids[0];
    if (ids.length > 1) {
      const status = await Promise.all(ids.map(id => host.trackPlayability("spotify:track:" + id).catch(() => undefined)));
      return ids.find((_, i) => status[i]?.playable) ?? ids[0];
    }
  }
}

async function reviewTrack(submission: ReviewTrackSource, host: Host) {
  const spotify = (links?: ReviewLink[]) =>
    links?.find(
      (link) =>
        link.platform === "spotify" &&
        /^[A-Za-z0-9]{22}$/.test(link.external_id),
    )?.external_id;
  const source = submission.id && !submission.proposed_links
    ? await reviewSubmission(submission.id).catch(() => submission) : submission;
  const songId = source.song_id ?? submission.song_id;
  const song = () => songId ? get<ReviewSong>(`/v1/songs/${segment(songId)}`).catch(() => undefined) : undefined;
  const proposed = spotify(source.proposed_links);
  if (proposed) return { id: proposed, song };
  const linked = await song();
  const direct = spotify(linked?.links);
  if (direct) return { id: direct, linked };
  const codes = new Set([...(source.proposed_links ?? []), ...(linked?.links ?? [])]
    .filter(link => link.platform === "isrc").map(link => normalizeIsrc(link.external_id)));
  for (const isrc of codes) {
    if (!isrc) continue;
    const id = await findRecording(host, isrc);
    if (id) return { id, linked, isrc };
  }
  return { linked, isrc: [...codes].find(Boolean) };
}

export type ReviewTrackSource = Partial<Pick<ReviewSubmission, "id" | "song_id" | "proposed_links">>;
export type ReviewTrack = { uri?: string; isrc?: string; cover?: string; artists?: string; artistLinks?: TtmlTrack["artists"] };
const reviewTracks = new Map<string, Promise<ReviewTrack>>();

export function reviewTrackInfo(submission: ReviewTrackSource, host: Host) {
  const proposed = submission.proposed_links?.filter(link => link.platform === "spotify" || link.platform === "isrc")
    .map(link => link.external_id).join(",");
  const key = `${submission.id ?? ""}:${submission.song_id ?? ""}:${proposed ?? ""}`;
  const cached = reviewTracks.get(key);
  if (cached) return cached;
  const info = reviewTrack(submission, host).then(async ({ id, linked, song, isrc }): Promise<ReviewTrack> => {
    const artists = linked?.artists?.join(", ");
    const cover = linked?.cover_url?.startsWith("https://") ? linked.cover_url : undefined;
    if (!id) return { artists, cover, isrc };
    const uri = `spotify:track:${id}`;
    const playing = host.track();
    if (playing?.id === id && playing.cover) return {
      uri, isrc, cover: playing.cover, artists: playing.artists,
      artistLinks: playing.artistLinks?.length ? playing.artistLinks : [{ name: playing.artists, uri: playing.artistUri }],
    };
    if (cover && artists) return { uri, isrc, cover, artists };
    const track = await host.lookupTrack(id).catch(() => undefined);
    const image = track?.album?.images?.findLast(image => image.url)?.url;
    const fallback = image ? undefined : await song?.();
    const fallbackCover = fallback?.cover_url?.startsWith("https://") ? fallback.cover_url : undefined;
    return { uri, isrc, cover: image ?? cover ?? fallbackCover, artistLinks: track?.artists,
      artists: track?.artists?.map(artist => artist.name).join(", ") || artists || fallback?.artists?.join(", ") };
  });
  reviewTracks.set(key, info);
  if (reviewTracks.size > 128) reviewTracks.delete(reviewTracks.keys().next().value!);
  void info.then(track => {
    if ((!track.cover || !track.uri) && reviewTracks.get(key) === info) reviewTracks.delete(key);
  }, () => {
    if (reviewTracks.get(key) === info) reviewTracks.delete(key);
  });
  return info;
}

export const REVIEWER_ROLES = ["reviewer", "moderator", "admin"];
export const canReview = (role?: string | null) =>
  !!role && REVIEWER_ROLES.includes(role);

export interface DiffLine {
  text: string;
  startMs?: number;
}
export type DiffRow =
  | { kind: "same"; text: string; retimed: boolean }
  | { kind: "added"; text: string }
  | { kind: "removed"; text: string };

// A line counts as retimed when its start moves more than this.
const RETIMED_MS = 40;

/** What an edit changes line by line: lines matched by their words, and
 *  matched lines flagged when their timing moved. */
export function diffLines(base: DiffLine[], head: DiffLine[]): DiffRow[] {
  const key = (line: DiffLine) => line.text.trim().toLowerCase();
  const rows = base.length;
  const cols = head.length;
  const left = base.map(key);
  const right = head.map(key);
  const lengths = Array.from({ length: rows + 1 }, () =>
    new Uint32Array(cols + 1),
  );
  for (let row = rows - 1; row >= 0; row--)
    for (let col = cols - 1; col >= 0; col--)
      lengths[row][col] =
        left[row] === right[col]
          ? lengths[row + 1][col + 1] + 1
          : Math.max(lengths[row + 1][col], lengths[row][col + 1]);
  const out: DiffRow[] = [];
  let row = 0;
  let col = 0;
  while (row < rows && col < cols) {
    if (left[row] === right[col]) {
      const before = base[row].startMs;
      const after = head[col].startMs;
      out.push({
        kind: "same",
        text: head[col].text,
        retimed:
          before !== undefined &&
          after !== undefined &&
          Math.abs(before - after) > RETIMED_MS,
      });
      row++;
      col++;
    } else if (lengths[row + 1][col] >= lengths[row][col + 1])
      out.push({ kind: "removed", text: base[row++].text });
    else out.push({ kind: "added", text: head[col++].text });
  }
  while (row < rows) out.push({ kind: "removed", text: base[row++].text });
  while (col < cols) out.push({ kind: "added", text: head[col++].text });
  return out;
}

const EDIT_KINDS = [
  "Lyrics",
  "Sections",
  "Singers",
  "Syllables",
  "Timing",
  "Background vocals",
  "Translations",
  "Romanization",
] as const;
export type EditKind = (typeof EDIT_KINDS)[number];

const lineKey = (line: Line) =>
  `${line.background ? "bg:" : ""}${line.text.trim().toLowerCase()}`;
const voicedWords = (line: Line) =>
  line.words
    .filter((word) => word.sung_by)
    .map((word) => `${word.text.trim()}:${word.sung_by}`)
    .join("|");
const moved = (a: number, b: number) => Math.abs(a - b) > RETIMED_MS;

/** What sort of edit a submission is, with how many lines each kind touches,
 *  so a reviewer can tell a sections pass from a retime at a glance. */
export function editKinds(
  before: Lyrics,
  after: Lyrics,
): { kind: EditKind; lines: number }[] {
  const base = before.lines;
  const head = after.lines;
  const width = head.length + 1;
  const best = new Uint16Array((base.length + 1) * width);
  for (let i = base.length - 1; i >= 0; i--)
    for (let j = head.length - 1; j >= 0; j--)
      best[i * width + j] =
        lineKey(base[i]) === lineKey(head[j])
          ? best[(i + 1) * width + j + 1] + 1
          : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);

  const counts = new Map<EditKind, number>();
  const add = (kind: EditKind) => counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const unmatched = (line: Line) =>
    add(line.background ? "Background vocals" : "Lyrics");
  let i = 0;
  let j = 0;
  while (i < base.length && j < head.length) {
    if (lineKey(base[i]) !== lineKey(head[j])) {
      if (best[(i + 1) * width + j] >= best[i * width + j + 1])
        unmatched(base[i++]);
      else unmatched(head[j++]);
      continue;
    }
    const a = base[i++];
    const b = head[j++];
    if (
      (a.section ?? "") !== (b.section ?? "") ||
      (a.section_singer ?? "") !== (b.section_singer ?? "")
    )
      add("Sections");
    if (
      a.opposite !== b.opposite ||
      JSON.stringify(a.voiceColors) !== JSON.stringify(b.voiceColors) ||
      a.sung_by !== b.sung_by ||
      voicedWords(a) !== voicedWords(b)
    )
      add("Singers");
    const split = (line: Line) =>
      line.words.map((word) => word.text.trim()).join("|");
    if (split(a) !== split(b)) add("Syllables");
    else if (
      moved(a.start_ms, b.start_ms) ||
      moved(a.end_ms, b.end_ms) ||
      a.words.some(
        (word, at) =>
          moved(word.start_ms, b.words[at].start_ms) ||
          moved(word.end_ms, b.words[at].end_ms),
      )
    )
      add("Timing");
    if (a.translation.trim() !== b.translation.trim()) add("Translations");
    if (a.romanization.trim() !== b.romanization.trim()) add("Romanization");
  }
  while (i < base.length) unmatched(base[i++]);
  while (j < head.length) unmatched(head[j++]);
  return EDIT_KINDS.filter((kind) => counts.has(kind)).map((kind) => ({
    kind,
    lines: counts.get(kind)!,
  }));
}
