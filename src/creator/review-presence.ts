import { useLayoutEffect, useState } from "react";
import { setReviewPresence, type ReviewPresence, type ReviewSubmission } from "./review-api";

export const reviewPresenceInterval = 30_000;

export type ReviewAvailability =
  | { status: "checking" | "available" | "unavailable" | "changed" }
  | { status: "busy"; reviewer: ReviewPresence };

export function useReviewPresence(submission: ReviewSubmission | undefined, active: boolean): ReviewAvailability | undefined {
  const id = submission?.id;
  const head_revision_id = submission?.head_revision_id;
  const [state, setState] = useState<ReviewAvailability>({ status: "checking" });
  useLayoutEffect(() => {
    if (!active || !id) return;
    const session = crypto.randomUUID();
    const revision = { id, head_revision_id };
    let closed = false;
    let timer: number | undefined;
    let pending: Promise<void> | undefined;
    let releaseNeeded = false;
    setState({ status: "checking" });
    const check = () => {
      if (closed) return;
      pending = setReviewPresence(revision, session, true).then(result => {
        if (result && "changed" in result) {
          if (!closed) setState({ status: "changed" });
          return;
        }
        releaseNeeded = !!result?.ours;
        if (closed) return;
        setState(result?.presence && !result.ours
          ? { status: "busy", reviewer: result.presence }
          : { status: "available" });
        if (result) timer = window.setTimeout(check, reviewPresenceInterval);
      }, () => {
        releaseNeeded = true;
        if (closed) return;
        setState(previous => previous.status === "busy" && Date.parse(previous.reviewer.expires_at) > Date.now()
          ? previous : { status: "unavailable" });
        timer = window.setTimeout(check, reviewPresenceInterval);
      });
    };
    check();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      void pending?.finally(() => {
        if (releaseNeeded) void setReviewPresence(revision, session, false).catch(() => {});
      });
    };
  }, [active, id, head_revision_id]);
  return active ? state : undefined;
}
