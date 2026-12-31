import { readLocal, writeLocal } from "./local-storage";
import { useTrackLyrics } from "./use-track-lyrics";
import { useLayoutEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { ChevronUp, FoldVertical, PanelLeftOpen, UnfoldVertical } from "lucide-react";
import type { Host, Track } from "./host";
import { createPortal } from "./host-dom";
import { Ambience } from "./lyssna/ambience";
import type { Lyrics } from "./lyssna/types";
import type { Settings } from "./settings";
import { appFontStyles, useLyricSizeStyles } from "./font-settings";
import { useReviewerSettings } from "./ttml-reviewer";
import { useWinter } from "./new-year";
import { nowPlayingVideo } from "./now-playing";
import { usePlayback } from "./playback";
import { currentWrappedCue, subscribeWrappedCue } from "./wrapped-cue";
import { MotionArtwork, useAlbumMotionArtwork } from "./motion-artwork";
import { useLiveSettings } from "./use-live-settings";
import { TrackLyrics } from "./track-lyrics";

type NowPlayingMode = "preview" | "expanded" | "collapsed";
const nowPlayingModeKey = "lyssna-lyrics.v1.now-playing-mode";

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
  // Retain the previous card's placement through a lookup, never its
  // lyrics. A fresh panel still waits for lyrics before expanding.
  const [hadLyrics, setHadLyrics] = useState(false);
  const available = hasLyrics || (show && data.waiting && hadLyrics);
  if (hadLyrics !== available) setHadLyrics(available);
  const replaceNative = show && (hasLyrics || data.waiting);
  useLayoutEffect(() => {
    panel.classList.toggle("lyssna-npv-replace-lyrics", replaceNative);
  }, [panel, replaceNative]);

  if (!show || (!available && settings.lyrics_hide_npv_empty)) return null;
  return <NowPlayingLyrics track={track} playing={playing} settings={settings} host={host} open={open} expand={expand}
    duration={duration} lyrics={data.lyrics} waiting={data.waiting} available={available} winter={winter} />;
}

function NowPlayingLyrics({ track, playing, settings, host, open, expand, duration, lyrics, waiting, available, winter }: {
  track: Track; playing: boolean; settings: Settings; host: Host; open: () => void; expand: (expanded: boolean) => void;
  duration: number; lyrics?: Lyrics; waiting: boolean; available: boolean; winter: boolean;
}) {
  const fonts = appFontStyles(settings);
  const lyricSizeStyles = useLyricSizeStyles(window, settings.lyric_size, true);
  const wrappedCue = useSyncExternalStore(subscribeWrappedCue, () => currentWrappedCue(host, track.id));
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
    {!collapsed && <div className="lyssna-now-playing-lines" data-scroll-size-contained=""><TrackLyrics key={track.id} track={track} host={host}
      playing={playing} settings={settings} compact duration={duration} lyrics={lyrics} waiting={waiting}
      wrappedCue={wrappedCue} /></div>}
  </aside>;
}

export function NowPlayingBackdrop({ host, panel }: { host: Host; panel: HTMLElement }) {
  const { track, playing } = usePlayback(host);
  const { settings } = useReviewerSettings(useLiveSettings(), track?.id);
  const enabled = !!track?.cover && settings.npv_ambience;
  const followMotion = settings.apple_animated_artwork !== "off" && !settings.reduce_motion;
  const findVideo = useMemo(() => nowPlayingVideo(panel, followMotion), [panel, followMotion]);

  useLayoutEffect(() => {
    if (!enabled) return;
    panel.classList.add("lyssna-npv-ambient-panel");
    return () => panel.classList.remove("lyssna-npv-ambient-panel");
  }, [enabled, panel]);

  return enabled && <Ambience image={track?.cover} animate={playing} reduceMotion={settings.reduce_motion}
    brightness={settings.lyrics_background_brightness} findVideo={findVideo} />;
}

function SpotifyMotionCovers({ host, playbar, sidebar }: { host: Host; playbar?: HTMLElement; sidebar?: HTMLElement }) {
  const { track, playing } = usePlayback(host, true);
  const target = sidebar ?? playbar;
  const cover = useAlbumMotionArtwork(track, !!target);
  // Keep the decoder in the sidebar so its ambience can sample the same video.
  return target ? createPortal(<MotionArtwork cover={cover} playing={playing}
    mirror={sidebar ? playbar : undefined} />, target) : null;
}

export function spotifyMotionCovers(host: Host) {
  const root = host.mount(document.createElement("div"));
  function slot() {
    const container = document.createElement("div");
    container.className = "lyssna-spotify-motion-cover";
    container.setAttribute("aria-hidden", "true");
    return container;
  }
  const playbar = slot();
  const sidebar = slot();
  let enabled = false;

  return {
    sync(show: boolean, playbarCover: HTMLElement | null, sidebarCover: HTMLElement | null) {
      if (enabled === show && playbar.parentElement === playbarCover && sidebar.parentElement === sidebarCover) return;
      enabled = show;
      if (playbarCover) {
        if (playbar.parentElement !== playbarCover) playbarCover.append(playbar);
      } else playbar.remove();
      if (sidebarCover) {
        if (sidebar.parentElement !== sidebarCover) sidebarCover.append(sidebar);
      } else sidebar.remove();
      root.render(show ? <SpotifyMotionCovers host={host}
        playbar={playbarCover ? playbar : undefined} sidebar={sidebarCover ? sidebar : undefined} /> : null);
    },
    dispose() {
      root.unmount();
      playbar.remove();
      sidebar.remove();
    },
  };
}
