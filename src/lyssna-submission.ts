import { retryAfterMs } from "./retry-after";
import { assistRequest } from "./assist-request";
import type { AssistHints } from "./creator/assist";
import type { Host, Track } from "./host";
import { rememberSubmittedTrack, syncFeedbackChanged } from "./creator/submission-feedback";
import { FormatFailure, type FormatOptions, type FormatReport } from "./creator/format-check";
import { readActAs, withActAs } from "./lyssna-act-as";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, lyssnaSessionIdentity, readLyssnaProfile } from "./lyssna-account";
import { lyssnaCooldownDiagnostic, lyssnaRetryAt } from "./lyssna-api";
import { diagnosticLoggingEnabled, logDiagnostic } from "./diagnostics";
import { readLyssnaLyrics } from "./lyssna-provider";
import { refreshSubmittedLyrics } from "./lyric-sources";
import type { AppleOriginal } from "./lyssna/types";
import { normalizeIsrc, spotifyTrackMetadata } from "./spotify-track-metadata";
import { drawLocalArtwork, isLocalArtwork } from "./lyssna/local-artwork";
import { catalogueId, localSongTags } from "./spotify-song";

export type SubmissionFeedback = { message: string } & (
  { approved: boolean; error?: false } | { approved: false; error: true }
);

const submissionErrors: Record<string, string> = {
  unauthorized: "Sign in to Lyssna in Settings to submit lyrics.",
  insufficient_scope: "Sign in to Lyssna again to submit lyrics.",
  unverified: "Confirm your email on lyssna.org before submitting lyrics.",
  pending_exists: "This song already has lyrics waiting for review.",
  own_open_edit: "You already have an open submission for this song.",
  no_changes: "These lyrics match what Lyssna already has.",
  links_conflict: "The track IDs in this file belong to different songs on Lyssna.",
  open_limit: "You’ve reached your limit for open submissions on Lyssna.",
  invalid_ttml: "Lyssna couldn’t read this TTML. Check the file and try again.",
  missing_songwriters: "Songwriter credits are missing. Add the credited writers in TTML Creator under Metadata > Add field > Songwriter.",
  apple_original_changed: "Lyssna no longer has the Apple Music version this draft started from. Your draft is still saved.",
  invalid_apple_original: "Lyssna couldn’t verify the original Apple Music sync. Your draft is still saved.",
  isrc_not_linked: "This Apple Music sync’s ISRC isn’t linked to the song on Lyssna. Your draft is still saved.",
};

function uploadLimited(stage: "history" | "submission", response?: Response) {
  const serverLimited = response?.status === 429;
  const [path, method] = stage === "history" ? ["/v1/me/submissions", "GET"] : ["/v1/submissions", "POST"];
  if (!serverLimited && Date.now() >= lyssnaRetryAt(path, method)) return false;
  if (diagnosticLoggingEnabled()) {
    logDiagnostic("api", "upload-limited", {
      stage, source: serverLimited ? "server-response" : "route-cooldown", status: response?.status ?? null,
      retryAfterMs: retryAfterMs(response?.headers.get("Retry-After") ?? null), ...lyssnaCooldownDiagnostic(path, method),
    });
  }
  return true;
}

export async function submissionBody(ttml: string, track: Track, host: Host, appleOriginal?: AppleOriginal,
  format?: FormatOptions, assist?: AssistHints) {
  const local = !!localSongTags(track.id);
  const localIsrc = local ? normalizeIsrc(track.isrc) : undefined;
  const validIsrc = localIsrc ?? appleOriginal?.isrc ?? await host.lookupIsrc(track.id, track.isrc).catch(() => undefined);
  let original = local && appleOriginal?.isrc !== localIsrc ? undefined : appleOriginal;
  if (original && original.timing_kind !== "word") {
    // Older drafts kept the source reference without its timing kind.
    const source = await readLyssnaLyrics({ ...track, isrc: original.isrc }, host.lookupIsrc, "apple_music").catch(() => undefined);
    if (source === undefined) throw new Error("Couldn’t check the original Apple Music sync. Your draft is still saved. Try again later.");
    const verified = source?.appleOriginal;
    original = verified?.apple_id === original.apple_id && verified.sha256 === original.sha256 ? verified : undefined;
  }
  const links = validIsrc ? [{ platform: "isrc", external_id: validIsrc }] : [];
  const metadata = local ? undefined : await spotifyTrackMetadata(track.id).catch(() => undefined);
  const extraIsrcs = [...new Set([validIsrc, ...(metadata?.isrcs ?? [])].filter((value): value is string => !!value))];
  if (!local) links.push({ platform: "spotify", external_id: track.id });
  const artists = track.artistLinks?.map(({ name }) => name).filter(Boolean);
  const body = {
    ttml, assist, links, title: track.title, ...format,
    ...(extraIsrcs.length && { extra_isrcs: extraIsrcs }),
    artists: artists?.length ? artists : [track.artists || track.artist].filter(Boolean),
    album: track.album || undefined,
  };
  const payload = original ? { ...body, apple_original: { apple_id: original.apple_id, sha256: original.sha256 } } : body;
  return { payload, body, original, validIsrc };
}

export type UploadReview = Awaited<ReturnType<typeof checkUploadHistory>>;

export async function checkUploadHistory() {
  const session = lyssnaSessionIdentity();
  if (!session) throw new Error(submissionErrors.unauthorized);
  const actingAs = readActAs();
  const assertCurrent = () => {
    if (session !== lyssnaSessionIdentity() || readActAs()?.id !== actingAs?.id)
      throw new Error("The account changed. Reopen the submission to review it again.");
  };
  const history = await lyssnaAccountRequest(withActAs("/v1/me/submissions?limit=1", actingAs)).catch(() => undefined);
  if (!hasLyssnaSession()) throw new Error(submissionErrors.unauthorized);
  if (history?.status === 403) throw new Error(submissionErrors.insufficient_scope);
  if (uploadLimited("history", history)) throw new Error("Lyssna is rate limiting uploads. Try again later.");
  const submissions: unknown = history?.ok ? await history.json().catch(() => null) : null;
  if (!Array.isArray(submissions)) throw new Error("Couldn’t check your Lyssna upload history. Try again later.");
  assertCurrent();
  return { first: submissions.length === 0, assertCurrent };
}

export async function submitLyssnaTtml(file: File, track: Track, host: Host, confirmation: UploadReview | (() => Promise<boolean>), appleOriginal?: AppleOriginal, format?: FormatOptions, assist?: AssistHints) {
  if (!hasLyssnaSession()) throw new Error(submissionErrors.unauthorized);
  const local = !!localSongTags(track.id);
  const localIsrc = local ? normalizeIsrc(track.isrc) : undefined;
  if (local && !localIsrc) throw new Error("Match the local file to an ISRC before submitting lyrics.");
  if (!local && !catalogueId.test(track.id)) throw new Error("Play a Spotify song to submit lyrics to Lyssna.");
  if (!/\.(ttml|xml)$/i.test(file.name)) throw new Error("Choose a TTML or XML lyrics file.");
  if (file.size > 2_000_000) throw new Error("Lyric file exceeds 2 MB.");

  const ttml = await file.text();
  if (!ttml.trim()) throw new Error("The TTML file is empty.");
  const review = typeof confirmation === "function" ? await checkUploadHistory() : confirmation;
  if (typeof confirmation === "function" && review.first && !await confirmation()) return;
  review.assertCurrent();

  const actingAs = readActAs();
  const path = actingAs ? withActAs("/v1/submissions", actingAs) : "/v1/submissions";
  const accountId = (cachedLyssnaProfile() ?? await readLyssnaProfile().catch(() => undefined))?.id;
  const { payload, body, original, validIsrc } = await submissionBody(ttml, track, host, appleOriginal, format, assist);
  const send = (payload: object) => {
    review.assertCurrent();
    return assistRequest(path, payload, undefined, accountId).catch(() => {
      throw new Error("Couldn’t confirm the upload. Check your submissions on Lyssna before trying again.");
    });
  };
  let response = await send(payload);
  const rejection = async (response?: Response) => await response?.json().catch(() => null) as
    { error?: string; message?: string; check?: FormatReport } | null | undefined;
  let problem = response?.ok ? undefined : await rejection(response);
  // Lyssna rejects line-synced Apple attribution before saving the submission.
  if (original && problem?.error === "apple_not_word_synced") {
    response = await send(body);
    problem = response?.ok ? undefined : await rejection(response);
  }
  if (!response?.ok) {
    if (problem?.error === "format_check_failed" && problem.check) throw new FormatFailure(problem.check);
    const known = problem?.error && Object.hasOwn(submissionErrors, problem.error) && submissionErrors[problem.error];
    if (known) throw new Error(known);
    if (uploadLimited("submission", response)) throw new Error("Lyssna is rate limiting uploads. Try again later.");
    if (!hasLyssnaSession()) throw new Error(submissionErrors.unauthorized);
    if (response && response.status >= 500) throw new Error("Couldn’t confirm the upload. Check your submissions on Lyssna before trying again.");
    if (typeof problem?.message === "string" && problem.message.trim() && problem.message.length <= 200) {
      throw new Error(problem.message);
    }
    throw new Error("Couldn’t upload to Lyssna. Try again later.");
  }
  const result = await response.json().catch(() => null) as {
    id?: string; submission_id?: string; updated?: boolean; status?: string; song_id?: string; song_title?: string; kind?: string;
    head_revision_id?: string; base_revision_id?: string;
  } | null;
  const title = typeof result?.song_title === "string" && result.song_title ? result.song_title : track.title || "This song";
  const status = result?.status;
  const submissionId = result?.submission_id || result?.id || result?.head_revision_id;
  if (!local && !actingAs && accountId && submissionId) rememberSubmittedTrack(accountId, submissionId, track.id);
  window.dispatchEvent(new Event(syncFeedbackChanged));
  const message = status === "approved" ? `${title} is live on Lyssna.`
    : result?.updated ? `Updated your submission for ${title}. It's waiting for review.`
    : status === "pending" ? `${result?.kind === "edit" ? "Your edit to " : ""}${title} is waiting for review on Lyssna.`
    : `${title} was submitted to Lyssna.`;
  if (status === "approved" || status === "pending") {
    const revision = result?.song_id && result.head_revision_id
      ? { songId: result.song_id, revision: result.head_revision_id, base: result.base_revision_id, pending: status === "pending", ttml } : undefined;
    if (revision || status === "approved") refreshSubmittedLyrics({ id: track.id, isrc: validIsrc ?? track.isrc }, revision);
  }
  if (local && isLocalArtwork(track.cover) && result?.song_id && /^[\da-f-]{36}$/i.test(result.song_id)) {
    const songId = result.song_id;
    void drawLocalArtwork(track.cover, document, 512, true).then(async (artwork) => {
      if (!artwork) return;
      const picture = await new Promise<Blob | null>(resolve => artwork.canvas.toBlob(resolve, "image/png"));
      if (picture) await lyssnaAccountRequest(`/v1/songs/${songId}/cover`, picture, "PUT");
    }).catch(() => {});
  }
  return { approved: status === "approved", message };
}
