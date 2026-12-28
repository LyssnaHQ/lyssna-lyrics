import { refreshSubmittedLyrics } from "../lyric-sources";
import { readLyssnaProfile } from "../lyssna-account";
import { readActAs, withActAs, type ActAs } from "../lyssna-act-as";
import type { FormatOptions } from "./format-report";
import { submissionPath, type ReviewSubmission } from "./review-api";
import type { ReviewRevision } from "./review-editor";
import { actingAdmin, canReviseSubmission, feedbackRequest, syncFeedbackChanged } from "./submission-feedback";

export async function resendSync({ id, revision, submitterId }: ReviewRevision, track: { id: string; isrc?: string },
  ttml: string, format?: FormatOptions, assist?: import("./assist").AssistHints) {
  const account = await readLyssnaProfile();
  const actingAs = readActAs();
  const accountId = actingAs ? actingAdmin(actingAs) : account?.id;
  if (!submitterId || !accountId || (actingAs?.id ?? accountId) !== submitterId) {
    throw new Error("Switch to the Lyssna account that submitted these lyrics. Your draft is still saved.");
  }
  const result = await updateSync({ id, revision, submitterId }, ttml, { accountId, actingAs }, format, assist);
  const approved = result.status === "approved";
  if (result.head_revision_id && result.song_id) refreshSubmittedLyrics(track, {
    songId: result.song_id, revision: result.head_revision_id, base: revision, pending: !approved, ttml,
  });
  return { approved, message: approved ? `${result.song_title} is live on Lyssna.` : `${result.song_title} is waiting for review on Lyssna.` };
}

async function updateSync({ id, revision, submitterId }: ReviewRevision, ttml: string,
  { accountId, actingAs }: { accountId: string; actingAs?: ActAs }, format?: FormatOptions, assist?: import("./assist").AssistHints) {
  const path = submissionPath(id);
  const asAccount = (path: string) => actingAs ? withActAs(path, actingAs) : path;
  const head: ReviewSubmission = await (await feedbackRequest(asAccount(path), { accountId })).json();
  if (head.submitter_id !== submitterId || head.head_revision_id !== revision || !canReviseSubmission(head)) {
    throw new Error("This submission changed. Reopen it from Sync feedback. Your draft is still saved.");
  }
  if (readActAs()?.id !== actingAs?.id) throw new Error("The acting account changed. Your draft is still saved.");
  const response = await feedbackRequest(asAccount(`${path}/ttml`), { ttml, accountId, format: { ...format, assist } }).catch((error: unknown) => {
    if (error instanceof TypeError) throw new Error("Couldn’t confirm the update. Refresh Sync feedback before trying again.");
    throw error;
  });
  const result: ReviewSubmission = await response.json();
  window.dispatchEvent(new Event(syncFeedbackChanged));
  return { ...result, song_title: result.song_title || head.song_title };
}
