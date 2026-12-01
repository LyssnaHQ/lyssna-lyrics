import { useEffect, useState, type RefObject } from "react";
import type { Host } from "../host";
import { reviewTrackInfo, type ReviewTrack, type ReviewTrackSource } from "./review-api";

export function useReviewTrack(host: Host, submission: ReviewTrackSource | undefined, whenVisible?: RefObject<HTMLElement | null>) {
  const [track, setTrack] = useState<{ source: ReviewTrackSource; info: ReviewTrack }>();
  useEffect(() => {
    if (!submission) return;
    let active = true;
    const set = (info: ReviewTrack) => { if (active) setTrack({ source: submission, info }); };
    const lookup = () => void reviewTrackInfo(submission, host).then(set, () => set({}));
    const target = whenVisible?.current;
    const observer = target && new IntersectionObserver(([entry]) => {
      if (!active || !entry?.isIntersecting || !entry.intersectionRatio) return;
      observer?.disconnect();
      lookup();
    }, { root: target.closest(".review-panel") });
    if (target && observer) observer.observe(target);
    else lookup();
    return () => { active = false; observer?.disconnect(); };
  }, [host, submission, whenVisible]);
  return track?.source === submission ? track?.info : undefined;
}
