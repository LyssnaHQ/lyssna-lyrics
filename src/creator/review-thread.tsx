import { noSnapshot, noSubscription } from "../change-listeners";
import { ignoreFailure } from "../ignore-failure";
import { hideBrokenImage } from "../listen";
import { dateAndTime } from "../local-date";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ReviewUsername } from "./review-labels";
import { UserRound } from "lucide-react";
import { currentReviewLinkPolicy, watchReviewLinkPolicy } from "../review-link-policy";
import type { ReviewComment, ReviewSubmission, ReviewTimelineEvent } from "./review-api";
import { reviewDecisionLabel } from "./review-timeline";
import type { reviewVersions } from "./review-actions";
import { hasReviewLink, TimestampText } from "./review-timestamps";
import { readFeedbackReviewer } from "./feedback-history";

type Message = {
  key: string;
  body: string;
  at?: string;
  millis: number;
  authorId?: string;
  author?: string;
  avatar?: string | null;
  decision?: string;
  upload?: string;
};

type Uploads = ReturnType<typeof reviewVersions>;
const messageTime = (at?: string) => at ? Date.parse(at) : NaN;
const profilePicture = (url?: string | null) => url?.startsWith("https://") ? url : undefined;

function threadMessages(comments: ReviewComment[] | undefined, notes: ReviewTimelineEvent[], uploads: Uploads, submission: ReviewSubmission) {
  const result: Message[] = notes.map((note, index) => ({
    key: `decision:${note.at}:${index}`, body: note.note ?? "", at: note.at, millis: messageTime(note.at),
    authorId: note.actor_id, author: note.actor_name, avatar: note.avatar_url ?? null, decision: note.kind,
  }));
  if (!result.length && submission.decision_note?.trim()) result.push({
    key: "decision", body: submission.decision_note, at: submission.decided_at, millis: messageTime(submission.decided_at),
    authorId: submission.decided_by, decision: submission.status,
  });
  // The picker orders uploads newest first. Keep equal timestamps in version order here.
  for (let i = uploads.length - 1; i >= 0; i--) {
    const event = uploads[i];
    const from = event.restored_version;
    const count = event.restored_lines;
    const action = event.kind === "submitted" || event.actor_id === submission.submitter_id
      ? "Submitted" : "Saved";
    result.push({
      key: `upload:${event.revision_id}`, at: event.at, millis: messageTime(event.at),
      authorId: event.actor_id, author: event.actor_name, avatar: event.avatar_url ?? null,
      upload: `${action} Version ${event.version}`,
      body: from == null ? "" : `Restored ${count ? count + " " : ""}${count === 1 ? "line" : "lines"} from ${from === 0 ? "the original lyrics" : "Version " + from}.`,
    });
  }
  for (const comment of comments ?? []) result.push({
    key: `comment:${comment.id}`, body: comment.body, at: comment.created_at, millis: messageTime(comment.created_at),
    authorId: comment.author_id, author: comment.author_name,
    avatar: comment.author_name ? comment.avatar_url : null,
  });
  return result.sort((a, b) => (a.millis || 0) - (b.millis || 0));
}

export const ReviewThread = memo(function ReviewThread({ comments, notes, uploads, submission, failed, sentId, seek }: {
  comments?: ReviewComment[];
  notes: ReviewTimelineEvent[];
  uploads: Uploads;
  submission: ReviewSubmission;
  failed: boolean;
  sentId?: string;
  seek?: (ms: number) => void;
}) {
  const messages = useMemo(() => threadMessages(comments, notes, uploads, submission), [comments, notes, uploads, submission]);
  const { provided, links } = useMemo(() => {
    const profiles = new Map<string, string | null>();
    let links = false;
    for (const { authorId, avatar, body } of messages) {
      links ||= hasReviewLink(body);
      if (authorId && avatar !== undefined && (!profiles.has(authorId) || avatar)) profiles.set(authorId, avatar);
    }
    return { provided: profiles, links };
  }, [messages]);
  const linkPolicy = useSyncExternalStore(
    links ? watchReviewLinkPolicy : noSubscription,
    links ? currentReviewLinkPolicy : noSnapshot,
  );
  const [profiles, setProfiles] = useState(() => new Map<string, Awaited<ReturnType<typeof readFeedbackReviewer>>>());
  const sentMessage = useRef<HTMLLIElement>(null);

  useEffect(() => {
    const missing = new Set<string>();
    for (const { authorId, avatar } of messages) {
      if (authorId && avatar === undefined && !provided.has(authorId) && !profiles.has(authorId)) missing.add(authorId);
    }
    if (!missing.size) return;
    const controller = new AbortController();
    // Older comment responses and a just-posted comment may lack the author's avatar.
    void Promise.all([...missing].map(async id =>
      [id, await readFeedbackReviewer(id, controller.signal).catch(ignoreFailure)] as const)).then(results => {
      if (!controller.signal.aborted) setProfiles(current => new Map([...current, ...results]));
    });
    return () => controller.abort();
  }, [messages, profiles, provided]);

  useLayoutEffect(() => {
    sentMessage.current?.scrollIntoView({ block: "nearest" });
  }, [sentId]);

  return <>
    {messages.length > 0 && <ol className="review-thread" aria-label="Review summary">
      {messages.map(({ key, body, at, millis, author, authorId, avatar, decision, upload }) => {
        const profile = authorId ? profiles.get(authorId) : undefined;
        const image = profilePicture(avatar ?? (authorId ? provided.get(authorId) : undefined) ?? profile?.avatar);
        const username = author ?? profile?.username;
        return <li key={key} className="review-thread-message" ref={key === `comment:${sentId}` ? sentMessage : undefined}>
          <span className="review-thread-avatar" aria-hidden="true">
            <UserRound size={15} strokeWidth={1.8} />
            {image && <img key={image} src={image} alt="" draggable={false} loading="lazy" referrerPolicy="no-referrer"
              onError={hideBrokenImage} />}
          </span>
          <div className="review-thread-content">
            <div className="review-thread-byline">
              <strong><ReviewUsername username={username} fallback={decision ? "Reviewer" : undefined} /></strong>
              {upload && <span className="review-decision-label">{upload}</span>}
              {Number.isFinite(millis) && <time className="review-meta" dateTime={at}>{dateAndTime(millis)}</time>}
              {decision && <span className="review-decision-label" data-decision={decision}>{reviewDecisionLabel(decision) ?? "Review note"}</span>}
            </div>
            {body && <p><TimestampText body={body} seek={seek} links={links} policy={linkPolicy} /></p>}
          </div>
        </li>;
      })}
    </ol>}
    {failed ? <p className="review-empty" role="status">Couldn't load the full summary.</p> :
      comments === undefined ? <p className="review-empty" role="status">Loading summary...</p> :
        !messages.length && <p className="review-empty">No activity yet.</p>}
  </>;
});
