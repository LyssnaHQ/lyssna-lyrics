import { useEffect, useState, type RefObject } from "react";
import type { Host } from "../host";
import { reviewTrackInfo, type ReviewTrack, type ReviewTrackSource } from "./review-track";
import { watchVisibility } from "./watch-visibility";

export function useReviewTrack(host: Host, submission: ReviewTrackSource | undefined, whenVisible?: RefObject<HTMLElement | null>) {
  const [track, setTrack] = useState<{ source: ReviewTrackSource; info: ReviewTrack }>();
  useEffect(() => {
    if (!submission) return;
    let active = true;
    const set = (info: ReviewTrack) => { if (active) setTrack({ source: submission, info }); };
    const lookup = () => void reviewTrackInfo(submission, host).then(set, () => set({}));
    const target = whenVisible?.current;
    let stop: (() => void) | undefined;
    if (!target) lookup();
    else stop = watchVisibility(target, entry => {
      if (!entry.isIntersecting || !entry.intersectionRatio) return;
      stop?.();
      stop = undefined;
      lookup();
    }, target.closest(".review-panel"));
    return () => { active = false; stop?.(); };
  }, [host, submission, whenVisible]);
  return track?.source === submission ? track?.info : undefined;
}
