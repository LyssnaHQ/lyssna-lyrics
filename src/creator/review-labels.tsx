import { useContext, useState } from "react";
import { isNumber } from "../value-types";
import { lyssnaProfileUrl, openCreditSheet, SongSheetContext } from "../song-sheet";
import type { LockHolder, ReviewSubmission } from "./review-api";

export const reviewTime = (submission: ReviewSubmission) => Date.parse(submission.decided_at ?? submission.submitted_at);

export const ago = (at: string | number) => {
  const minutes = Math.max(0, (Date.now() - (isNumber(at) ? at : Date.parse(at))) / 60000);
  if (minutes < 60) return `${Math.round(minutes)}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / 60 / 24)}d ago`;
};
const submitterRoles = ["Lysnner", "Syncer", "Regular", "Trusted"];
export const submitterRole = (submission: ReviewSubmission) => submitterRoles[submission.submitter_tier] ?? "Unknown role";

export function ReviewUsername({ username, fallback = "Deleted user" }: { username?: string | null; fallback?: string }) {
  const open = useContext(SongSheetContext);
  if (!username) return <>{fallback}</>;
  return <a className="review-username" href={lyssnaProfileUrl(username)} target="_blank" rel="noopener noreferrer"
    aria-haspopup={open ? "dialog" : undefined} onClick={event => openCreditSheet(event, open)}>@{username}</a>;
}

export function HolderFace({ holder }: { holder: LockHolder }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="review-holder-face" aria-hidden="true">
      {holder.avatar_url && !broken
        ? <img src={holder.avatar_url} alt="" onError={() => setBroken(true)} />
        : (holder.username || "?").charAt(0).toUpperCase()}
    </span>
  );
}
