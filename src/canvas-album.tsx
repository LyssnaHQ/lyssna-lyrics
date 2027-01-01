import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { watchArtworkQueue } from "./artwork-queue";
import { createChangeListeners } from "./change-listeners";
import { useCommittedRef } from "./component-refs";
import type { CanvasInfo, Host } from "./host";
import { watchArtworkColor } from "./lyssna/artwork-color";
import { canBridgeTrackGap, playbackGapMs } from "./playback";
import { catalogueTrack } from "./spotify-song";
import { CanvasArtwork, useCanvas } from "./spotify-artwork";

type Candidate = { from: string; id: string };
type Staged = { item: Candidate; info: CanvasInfo; video: HTMLVideoElement };

// Publish only committed attachments. The lyrics view reads the matching
// source when the song changes and only subscribes during a player gap.
export function createCanvasQueue() {
  const { subscribe, notify } = createChangeListeners();
  let staged: Staged | undefined;
  return {
    subscribe,
    read: () => staged,
    lookup: (id: string) => staged?.item.id === id ? staged.info : undefined,
    attach(next?: Staged) {
      staged = next;
      notify();
    },
  };
}

type AlbumProps = {
  host: Host; view: Window; trackId?: string; playing: boolean; enabled: boolean;
  queue: ReturnType<typeof createCanvasQueue>; foreground: ReactNode; children: ReactNode;
};

/** Keep one paused Canvas in the same view as the playing track. Wait for
 * skips and queue edits to settle before opening another media source. */
export function CanvasAlbum({ host, view, trackId, playing, enabled, queue, foreground, children }: AlbumProps) {
  const [queued, setQueued] = useState<Candidate>();
  const candidate = useCommittedRef(queued);
  // Attaching a hidden video doesn't change the playing view. Only consult
  // the last committed attachment when playback enters a gap, and never
  // carry an older candidate across a simultaneous queue edit.
  const staged = queue.read();
  // A video already attached here may still be waiting for its manifest or
  // first frame. Keep its current load alive for the same bounded handoff.
  const gapVideo = !trackId && queued && staged?.item === queued ? staged.video : null;
  // Let sync distinguish an ordinary pause from a pending promotion
  // before dropping a candidate already attached to this view.
  const watching = enabled && (!!queued || (!!trackId && playing));
  // The queue listener restarts on an empty player update. Keep its
  // in-flight cover until the next display track can claim the request,
  // including for songs with artwork but no Canvas.
  const stopCover = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => {
    stopCover.current?.();
    stopCover.current = undefined;
  }, [host, view, watching]);
  useEffect(() => {
    if (!watching) return setQueued(undefined);
    const from = trackId;
    if (from) setQueued(item => item?.from === from ? item : undefined);
    let target: string | null | undefined = null;
    let timer: number | undefined;
    let deadline = 0;
    let waitingForCover: string | undefined;
    function prepareCover(id?: string) {
      stopCover.current?.();
      const cover = id && host.upcomingCover(id);
      waitingForCover = cover ? undefined : id;
      stopCover.current = cover ? watchArtworkColor(cover) : undefined;
    }
    function sync() {
      // The host can advance before React commits the new track. Leave
      // its staged video in place for that first render.
      if (host.trackId() !== from) return;
      const allowed = watcher.allowed();
      // Never select a new candidate while Spotify has no display item.
      if (!from) {
        if (!allowed || !(gapVideo || stopCover.current) || !canBridgeTrackGap(host)) return setQueued(undefined);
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
      if (next === undefined) {
        prepareCover();
        target = undefined;
        view.clearTimeout(timer);
        timer = undefined;
        return setQueued(undefined);
      }
      const id = next.match(catalogueTrack)?.[1];
      // A short-lived queue change can precede the display update. Keep
      // the old image with its video until the change sticks, or until a
      // new display track has had a chance to claim it.
      if (next !== target) {
        waitingForCover = undefined;
        if (!prepared) prepareCover();
      }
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
        if (!id || id === from) {
          prepareCover();
          return setQueued(undefined);
        }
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
        prepareCover();
        const video = queue.read()?.video;
        if (video && video.readyState >= video.HAVE_ENOUGH_DATA) return;
        setQueued(current => current === item ? undefined : current);
      }, playbackGapMs);
    }
    const watcher = watchArtworkQueue(host, view, sync);
    sync();
    return () => {
      view.clearTimeout(timer);
      watcher.stop();
    };
  }, [host, view, trackId, watching, gapVideo, candidate, queue]);

  const preparing = watching && !!queued && (trackId ? queued.from === trackId : !!gapVideo);
  const info = useCanvas(host, queued?.id, preparing);
  const attach = useCallback((video: HTMLVideoElement | null) => {
    queue.attach(video && queued && info ? { item: queued, info, video } : undefined);
  }, [queue, queued, info]);
  const discard = () => setQueued(item => item === queued ? undefined : item);
  if (!trackId && !info) return null;
  // Keep both videos as keyed siblings, even across an empty player update.
  return <div className={trackId ? "lyrics-album" : "lyrics-canvas-preload"}>
    {foreground}
    {info && queued && <CanvasArtwork key={queued.id} info={info}
      cover="" playing={false} preparing="queue" onUnavailable={discard} onVideo={attach} />}
    {children}
  </div>;
}
