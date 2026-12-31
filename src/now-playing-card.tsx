import { readLocal, writeLocal } from "./local-storage";
import { useTrackLyrics } from "./use-track-lyrics";
import { useLayoutEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type RefObject } from "react";
import { ChevronUp, FoldVertical, PanelLeftOpen, UnfoldVertical } from "lucide-react";
import type { Host, Track } from "./host";
import { Ambience } from "./lyssna/ambience";
import { LyricsSkeleton } from "./lyssna/renderer";
import type { Lyrics } from "./lyssna/types";
import type { Settings } from "./settings";
import { appFontStyles, useLyricSizeStyles } from "./font-settings";
import { useReviewerSettings } from "./ttml-reviewer";
import { useWinter } from "./new-year";
import { nowPlayingVideo, type SidebarMotionVideo } from "./now-playing";
import { canBridgeTrackGap, playbackGapMs, usePlayback } from "./playback";
import { currentWrappedCue, subscribeWrappedCue } from "./wrapped-cue";
import { MotionArtwork, useAlbumMotionArtwork, type MotionSlots } from "./motion-artwork";
import { useLiveSettings } from "./use-live-settings";
import { TrackLyrics } from "./track-lyrics";

type NowPlayingMode = "preview" | "expanded" | "collapsed";
const nowPlayingModeKey = "lyssna-lyrics.v1.now-playing-mode";

// Keep an existing surface through a lookup or a short gap in the player
// state. Never mount a fresh one until there's content to show.
function usePanelContent(host: Host, { ready, waiting, betweenSongs }: {
  ready: boolean; waiting?: boolean; betweenSongs: boolean;
}) {
  const [shown, setShown] = useState(ready);
  const gap = shown && betweenSongs && canBridgeTrackGap(host);
  const visible = ready || gap || (!!waiting && shown);
  if (shown !== visible) setShown(visible);
  useLayoutEffect(() => {
    if (!gap) return;
    const timer = window.setTimeout(() => setShown(false), playbackGapMs);
    return () => window.clearTimeout(timer);
  }, [gap]);
  return visible;
}

export function NowPlayingCard({ host, panel, open, expand }: {
  host: Host; panel: HTMLElement; open: () => void; expand: (expanded: boolean) => void;
}) {
  const { track, playing } = usePlayback(host);
  const { settings } = useReviewerSettings(useLiveSettings(), track?.id);
  const duration = host.duration();
  const winterEnabled = !!track && !settings.lyrics_hide_npv && settings.lyrics_snowfall &&
    (settings.lyrics_snow_frost || settings.lyrics_snow_glow);
  const data = useTrackLyrics(settings.lyrics_hide_npv ? null : track, duration, window, settings, host,
    { seasonal: winterEnabled && !settings.lyrics_snow_all });
  const winter = useWinter(window, winterEnabled, settings, track?.id, data.gimmicks?.winter);
  const show = !!track && !settings.lyrics_hide_npv && !data.lyrics?.instrumental;
  const hasLyrics = show && !!data.lyrics?.lines.length;
  const available = usePanelContent(host, {
    ready: hasLyrics, waiting: show && data.waiting, betweenSongs: !track && !settings.lyrics_hide_npv,
  });
  const gap = !track && available;
  const replaceNative = gap || (show && (hasLyrics || data.waiting));
  useLayoutEffect(() => {
    panel.classList.toggle("lyssna-npv-replace-lyrics", replaceNative);
  }, [panel, replaceNative]);

  if ((!show && !gap) || (!available && settings.lyrics_hide_npv_empty)) return null;
  return <NowPlayingLyrics track={track} playing={playing} settings={settings} host={host} open={open} expand={expand}
    duration={duration} lyrics={track ? data.lyrics : undefined} waiting={gap || data.waiting} available={available} winter={winter} />;
}

function NowPlayingLyrics({ track, playing, settings, host, open, expand, duration, lyrics, waiting, available, winter }: {
  track: Track | null; playing: boolean; settings: Settings; host: Host; open: () => void; expand: (expanded: boolean) => void;
  duration: number; lyrics?: Lyrics; waiting: boolean; available: boolean; winter: boolean;
}) {
  const fonts = appFontStyles(settings);
  const lyricSizeStyles = useLyricSizeStyles(window, settings.lyric_size, true);
  const wrappedCue = useSyncExternalStore(subscribeWrappedCue, () => track ? currentWrappedCue(host, track.id) : undefined);
  const [mode, setMode] = useState<NowPlayingMode>(() => {
    const saved = readLocal(nowPlayingModeKey);
    return saved === "expanded" || saved === "collapsed" ? saved : "preview";
  });
  const hasLyrics = !!lyrics?.lines.length;
  const expanded = mode === "expanded" && available;
  const collapsed = mode === "collapsed";

  useLayoutEffect(() => {
    if (!expanded) return;
    expand(true);
    return () => expand(false);
  }, [expand, expanded]);

  function change(next: NowPlayingMode) {
    writeLocal(nowPlayingModeKey, next);
    setMode(next);
  }

  const expandLabel = expanded ? "Exit expanded lyrics" : "Expand lyrics";
  const collapseLabel = collapsed ? "Show lyrics" : "Collapse lyrics";
  return <aside className={`lyssna-now-playing-card lyric-preview${expanded ? " expanded" : ""}${collapsed ? " collapsed" : ""}${settings.reduce_motion ? " reduce-motion" : ""}`}
    aria-label="Lyssna Lyrics preview" aria-busy={waiting && !hasLyrics || undefined} data-has-lyrics={hasLyrics || undefined}
    data-frost={winter && settings.lyrics_snow_frost || undefined}
    data-icy-glow={winter && settings.lyrics_snow_glow || undefined}
    style={{ ...fonts, ...lyricSizeStyles } as CSSProperties}>
    <header>
      <h2>Lyrics</h2>
      <div className="lyssna-now-playing-actions">
        <button type="button" className="lyric-card-control" aria-label="Open lyrics" title="Open lyrics" onClick={open}><PanelLeftOpen size={18} /></button>
        <button type="button" className="lyric-card-control" aria-label={expandLabel} title={expandLabel} aria-pressed={expanded}
          disabled={!expanded && !hasLyrics} onClick={() => change(expanded ? "preview" : "expanded")}>
          {expanded ? <FoldVertical size={18} /> : <UnfoldVertical size={18} />}
        </button>
        <button type="button" className="lyric-card-control lyric-card-toggle" aria-label={collapseLabel} title={collapseLabel}
          aria-expanded={!collapsed} onClick={() => change(collapsed ? "preview" : "collapsed")}><ChevronUp size={18} /></button>
      </div>
    </header>
    {!collapsed && <div className="lyssna-now-playing-lines" data-scroll-size-contained="">
      {track ? <TrackLyrics key={track.id} track={track} host={host}
        playing={playing} settings={settings} compact duration={duration} lyrics={lyrics} waiting={waiting}
        wrappedCue={wrappedCue} /> : settings.lyrics_skeleton && <LyricsSkeleton />}
    </div>}
  </aside>;
}

export function NowPlayingBackdrop({ host, panel, motionVideo }: {
  host: Host; panel: HTMLElement; motionVideo: SidebarMotionVideo;
}) {
  const { track, playing } = usePlayback(host);
  const { settings } = useReviewerSettings(useLiveSettings(), track?.id);
  const enabled = usePanelContent(host, {
    ready: !!track?.cover && settings.npv_ambience, betweenSongs: !track && settings.npv_ambience,
  });
  const followMotion = settings.apple_animated_artwork !== "off" && !settings.reduce_motion;
  const findVideo = useMemo(() => nowPlayingVideo(panel, followMotion ? motionVideo : undefined),
    [panel, followMotion, motionVideo]);

  useLayoutEffect(() => {
    if (!enabled) return;
    panel.classList.add("lyssna-npv-ambient-panel");
    return () => panel.classList.remove("lyssna-npv-ambient-panel");
  }, [enabled, panel]);

  // Retain the blurred texture during a gap without following the old video.
  return enabled && <Ambience image={track?.cover} animate={!!track && playing} reduceMotion={settings.reduce_motion}
    brightness={settings.lyrics_background_brightness} findVideo={track ? findVideo : undefined} />;
}

function SpotifyMotionCovers({ host, decoder, ...slots }: MotionSlots & {
  host: Host; decoder: RefObject<HTMLVideoElement | null>;
}) {
  const { track, playing } = usePlayback(host, true);
  const cover = useAlbumMotionArtwork(track, true);
  return <MotionArtwork cover={cover} playing={playing} decoder={decoder} slots={slots} />;
}

export function spotifyMotionCovers(host: Host) {
  // Spotify replaces either cover slot during layout changes. Keep the
  // decoder connected outside both so a sidebar toggle cannot restart it.
  const container = document.createElement("div");
  container.style.cssText = "position:fixed;inset:0 auto auto 0;pointer-events:none";
  container.setAttribute("aria-hidden", "true");
  const decoder = { current: null as HTMLVideoElement | null };
  const root = host.mount(container);
  function slot() {
    const container = document.createElement("div");
    container.className = "lyssna-spotify-motion-cover";
    container.setAttribute("aria-hidden", "true");
    return container;
  }
  const playbar = slot();
  const sidebar = slot();
  let releaseTimer = 0;
  function release() {
    releaseTimer = 0;
    root.render(null);
    container.remove();
  }
  return {
    video(panel: HTMLElement) {
      if (decoder.current && panel.contains(sidebar)) return decoder.current;
    },
    sync(show: boolean, playbarCover: HTMLElement | null, sidebarCover: HTMLElement | null) {
      const active = show && !!(playbarCover || sidebarCover);
      if (container.isConnected === active &&
          playbar.parentElement === playbarCover && sidebar.parentElement === sidebarCover) return;
      if (playbarCover) {
        if (playbar.parentElement !== playbarCover) playbarCover.append(playbar);
      } else playbar.remove();
      if (sidebarCover) {
        if (sidebar.parentElement !== sidebarCover) sidebarCover.append(sidebar);
      } else sidebar.remove();
      // Both native slots can disappear for a few frames during a panel
      // swap. Keep the decoder warm once, even if more mutations arrive.
      if (!active && show && decoder.current && !document.hidden) {
        releaseTimer ||= window.setTimeout(release, 150);
        return;
      }
      window.clearTimeout(releaseTimer);
      releaseTimer = 0;
      if (active) {
        if (!container.isConnected) document.body.append(container);
        root.render(<SpotifyMotionCovers host={host} decoder={decoder}
          playbar={playbarCover ? playbar : undefined} sidebar={sidebarCover ? sidebar : undefined} />);
      } else release();
    },
    dispose() {
      window.clearTimeout(releaseTimer);
      root.unmount();
      container.remove();
      playbar.remove();
      sidebar.remove();
    },
  };
}
