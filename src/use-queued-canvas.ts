import { useCallback, useEffect, useRef, useState } from "react";
import { useCommittedRef } from "./component-refs";
import type { Host } from "./host";
import { listen, onVisibilityChange } from "./listen";
import { watchArtworkColor } from "./lyssna/artwork-color";
import { motionPreference } from "./motion-preference";
import { canBridgeTrackGap, playbackGapMs } from "./playback";
import { playbackState } from "./playback-state";
import { catalogueTrack } from "./spotify-song";
import { useCanvas } from "./spotify-artwork";

/** Keep one paused Canvas in the same view as the playing track. Wait for
 * skips and queue edits to settle before opening another media source. */
export function useQueuedCanvas(host: Host, view: Window, trackId: string | undefined, playing: boolean, enabled: boolean) {
  const [queued, setQueued] = useState<{ from: string; id: string }>();
  const candidate = useCommittedRef(queued);
  // Attaching a hidden video doesn't change the playing view. Only consult
  // the last committed attachment when playback enters a gap, and never
  // carry an older candidate across a simultaneous queue edit.
  const staged = useRef<{ item: typeof queued; video: HTMLVideoElement } | null>(null);
  const attach = useCallback((video: HTMLVideoElement | null) => {
    staged.current = video ? { item: queued, video } : null;
  }, [queued]);
  const gapVideo = !trackId && queued && staged.current?.item === queued ? staged.current.video : null;
  // Let sync distinguish an ordinary pause from a pending promotion
  // before dropping a candidate already attached to this view.
  const watching = enabled && (trackId ? playing || !!queued : !!gapVideo);
  useEffect(() => {
    if (!watching) return setQueued(undefined);
    const from = trackId;
    if (from) setQueued(item => item?.from === from ? item : undefined);
    const motion = motionPreference(view);
    const connection = (view.navigator as Navigator & { connection?: Partial<EventTarget> & { saveData?: boolean } }).connection;
    let target: string | null | undefined = null;
    let timer: number | undefined;
    let deadline = 0;
    let waitingForCover: string | undefined;
    let stopCover: (() => void) | undefined;
    function prepareCover(id?: string) {
      stopCover?.();
      const cover = id && host.upcomingCover(id);
      waitingForCover = cover ? undefined : id;
      stopCover = cover ? watchArtworkColor(cover) : undefined;
    }
    function sync() {
      // The host can advance before React commits the new track. Leave
      // its staged video in place for that first render.
      if (host.trackId() !== from) return;
      const allowed = !view.document.hidden && view.navigator.onLine && !connection?.saveData &&
        !motion.matches && host.repeat() !== "track";
      // Spotify can briefly clear its current item between songs. Retain
      // only an existing decoded frame. Never start a load in this gap.
      if (!from) {
        if (!allowed || !gapVideo || gapVideo.error || gapVideo.readyState < gapVideo.HAVE_CURRENT_DATA ||
            !canBridgeTrackGap(host)) return setQueued(undefined);
        timer ??= view.setTimeout(() => { if (!host.trackId()) setQueued(undefined); }, playbackGapMs);
        return;
      }
      const next = allowed && host.playing() ? host.upcomingUri() ?? "" : undefined;
      if (next === target && timer === undefined) {
        // The queue can supply artwork later than the track URI.
        if (waitingForCover) prepareCover(waitingForCover);
        return;
      }
      // The player can already be on the prepared song while the display
      // still shows its predecessor. Don't evict it for the following song
      // or a paused state between those two updates.
      const item = candidate.current;
      const prepared = item?.from === from ? `spotify:track:${item.id}` : undefined;
      if (allowed && prepared && host.playbackItemUri() === prepared) {
        target = prepared;
        view.clearTimeout(timer);
        timer = undefined;
        return;
      }
      if (next !== target) prepareCover();
      if (next === undefined) {
        target = undefined;
        view.clearTimeout(timer);
        timer = undefined;
        return setQueued(undefined);
      }
      const id = next.match(catalogueTrack)?.[1];
      const remaining = host.duration() - host.position();
      // A seek can move the handoff inside the original debounce window.
      // Bring the load forward without letting progress events postpone it.
      const delay = !id || id === from ? 250
        : remaining > 0 && remaining < 15_000 ? Math.min(250, remaining / 4) : 2_500;
      const due = view.performance.now() + delay;
      if (next === target && due >= deadline) return;
      target = next;
      deadline = due;
      view.clearTimeout(timer);
      function stillWanted() {
        if (host.trackId() !== from) {
          // Let a transient host mismatch retry on the next matching update.
          timer = undefined;
          target = null;
          return false;
        }
        // Leave the timer marked pending so sync rechecks playback ownership
        // even if Spotify advanced silently without changing the queue URI.
        const pending = timer;
        sync();
        return timer === pending && target === next;
      }
      const load = () => {
        if (!stillWanted()) return;
        timer = undefined;
        if (!id || id === from) return setQueued(undefined);
        prepareCover(id);
        setQueued(item => item?.from === from && item.id === id ? item : { from, id });
      };
      if (!prepared || prepared === next || delay <= playbackGapMs) {
        timer = view.setTimeout(load, delay);
        return;
      }
      // Give an advancing player time to claim its video. After that, stop
      // downloading a displaced candidate without moving the new deadline.
      timer = view.setTimeout(() => {
        if (!stillWanted()) return;
        timer = view.setTimeout(load, Math.max(0, due - view.performance.now()));
        const video = staged.current?.video;
        if (video && video.readyState >= video.HAVE_ENOUGH_DATA) return;
        setQueued(current => current === item ? undefined : current);
      }, playbackGapMs);
    }
    const unwatch = playbackState(host).subscribe(sync);
    const stopVisibility = onVisibilityChange(sync, view.document);
    const online = listen(view, "online", sync);
    const offline = listen(view, "offline", sync);
    const stopMotion = listen(motion, "change", sync);
    connection?.addEventListener?.("change", sync);
    sync();
    return () => {
      view.clearTimeout(timer);
      stopCover?.();
      unwatch();
      stopVisibility();
      online();
      offline();
      stopMotion();
      connection?.removeEventListener?.("change", sync);
    };
  }, [host, view, trackId, watching, gapVideo, candidate]);

  const info = useCanvas(host, queued?.id, !!queued && !!(trackId || gapVideo));
  const next = info && queued && watching && (!trackId || queued.from === trackId) ? { id: queued.id, info } : undefined;
  return {
    next, attach,
    promoted: queued?.id === trackId ? info : undefined,
    discard: () => setQueued(item => item === queued ? undefined : item),
  };
}
