import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { hangulSample, loadHangul } from "./fonts/hangul";
import type { Host, Track } from "./host";
import { ignoreFailure } from "./ignore-failure";
import { preloadQueuedLyrics } from "./lyric-sources";
import type { Lyrics } from "./lyssna/types";
import type { Settings } from "./settings";
import { TrackArtwork } from "./spotify-artwork";
import { usePosition, type PositionFrame } from "./playback";
import type { CreatorPlayback } from "./creator/surface";
import type { WrappedCue } from "./wrapped-cue";

export type LyricPlaybackOptions = {
  track: Track; host: Host; playing: boolean; duration: number; settings: Settings;
  compact?: boolean; view?: Window; fullView?: boolean;
  localPlayback?: CreatorPlayback; wrappedCue?: WrappedCue;
};

export type RenderLyrics = (position: number, frameConsumer: PositionFrame | undefined, upNext: ReactNode) => ReactNode;

function useQueuePreload({ track, host, settings, view = window }: LyricPlaybackOptions, nearEnd: boolean) {
  const { lyrics_source_order, lyrics_sources_disabled, lyrics_display_uncurated } = settings;
  useEffect(() => {
    if (!nearEnd || view.document.hidden || !navigator.onLine || host.repeat() === "track") return;
    let active = true;
    const timer = view.setTimeout(() => {
      const seen = new Set([track.id]);
      const upcoming = [host.upcomingLyrics(0), host.upcomingLyrics(1)];
      const preload = async () => {
        for (const [index, next] of upcoming.entries()) {
          if (!next || seen.has(next.id)) continue;
          const current = () => {
            if (!active || view.document.hidden || !navigator.onLine || host.repeat() === "track") return false;
            const queued = host.upcomingLyrics(index);
            return queued?.id === next.id && queued.dj === next.dj;
          };
          if (!current()) break;
          seen.add(next.id);
          const files = await preloadQueuedLyrics(next, host, { lyrics_source_order, lyrics_sources_disabled, lyrics_display_uncurated },
            current).catch(ignoreFailure);
          if (!files || !current()) continue;
          const sample = files.map(hangulSample).find(Boolean);
          if (sample) void loadHangul(view.document, sample);
        }
      };
      void preload();
    }, 350);
    return () => { active = false; view.clearTimeout(timer); };
  }, [nearEnd, host, lyrics_source_order, lyrics_sources_disabled, lyrics_display_uncurated, track.id, track.dj, view]);
}

function useUpNext(host: Host, trackId: string, second?: number) {
  return useMemo(() => {
    const upcoming = second === undefined ? undefined : host.upcoming();
    return upcoming && <div className="lyrics-up-next">
      <button type="button" className="lyrics-up-next-body first" onClick={host.next}>
        <TrackArtwork key={upcoming.image || `${upcoming.title}:${upcoming.artist}`} src={upcoming.image} alternate={upcoming.alternate} />
        <span className="lyrics-up-next-text"><small className="rainbow-text">Up next</small>
          <strong className="lyrics-up-next-title rainbow-text">{upcoming.title}</strong>
          <span className="lyrics-up-next-artist rainbow-text">{upcoming.artist}</span></span>
      </button>
    </div>;
  }, [host, second, trackId]);
}

// Only this component and the display need to follow the playback clock.
export function LyricPlayback({ options, rendered, render }: {
  options: LyricPlaybackOptions;
  rendered?: Lyrics;
  render: RenderLyrics;
}) {
  const { track, host, playing, settings, view = window, fullView = !options.compact, duration, localPlayback, wrappedCue } = options;
  const frameConsumer = useRef<PositionFrame["current"]>(undefined);
  const timed = wrappedCue || (rendered?.synced && !rendered.instrumental && rendered.lines.length);
  // Loading, missing and instrumental screens only need the preload window.
  const queueOnly = !wrappedCue && (!rendered || rendered.instrumental);
  const canPreload = playing && !localPlayback && !wrappedCue && duration > 0;
  const nearFinish = (position: number) => canPreload && position >= duration - 10_000 && position < duration;
  const showQueue = !queueOnly && fullView && settings.lyrics_up_next && duration > 0;
  const queueSecond = (position: number) => showQueue && position >= duration - 30_000
    ? Math.floor(position / 1000) : undefined;
  const position = usePosition(host, playing, view, localPlayback?.read, timed ? 0 : 250, frameConsumer,
    queueOnly ? nearFinish : undefined,
    (from, to) => nearFinish(from) !== nearFinish(to) || queueSecond(from) !== queueSecond(to));
  useQueuePreload(options, nearFinish(position));

  const upNext = useUpNext(host, track.id, queueSecond(position));
  // Spotify's progress can still report the previous position while a preview seek settles.
  const pendingCue = wrappedCue && performance.now() - wrappedCue.requestedAt < 750 &&
    (position < wrappedCue.positionMs || position > wrappedCue.positionMs + 1000);
  return render(pendingCue ? wrappedCue.positionMs : position, wrappedCue ? undefined : frameConsumer, upNext);
}
