import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactElement, type ReactNode, type RefObject } from "react";
import { ChevronUp, Disc3, FilePenLine, FoldVertical, ListMusic, MessagesSquare, MicVocal, Music2, PanelLeftOpen, Settings as GearIcon, UnfoldVertical, X } from "lucide-react";
import { getHost, type CanvasInfo, type Host, type Root, type Track } from "./host";
import { createPortal } from "./host-dom";
import { startBeatSaberLyrics } from "./beatsaber-lyrics";
import { diagnosticLoggingEnabled, logDiagnostic, registerDiagnosticSampler, setDiagnosticLogging } from "./diagnostics";
import { spotifySongKey, spotifySongUri } from "./spotify-song";
import { useArtworkColor } from "./lyssna/artwork-color";
import { Ambience } from "./lyssna/ambience";
import { setFrameCap } from "./lyssna/frame-cap";
import { FullscreenHeartIcon, FullscreenPauseIcon, FullscreenPlayIcon, FullscreenRepeatIcon, FullscreenShuffleIcon, FullscreenVolumeIcon, SkipNextIcon, SkipPreviousIcon } from "./lyssna/fullscreen-icons";
import { LyricsDisplay, LyricsSkeleton, WriterCredits } from "./lyssna/renderer";
import { rainbowMode } from "./lyssna/rainbow-text";
import { markerColour } from "./lyssna/highlighter";
import { SpaceGravityLyrics } from "./lyssna/space-gravity-lyrics";
import type { VisualiserFrame } from "./lyssna/visualiser-frame";
import { CinemaModeIcon, CompactIcon, FullScreenIcon, HideArtworkIcon, RetryIcon, SwapSidesIcon, UploadIcon, WordSyncIcon } from "./lyssna/toolbar-icons";
import type { Lyrics } from "./lyssna/types";
import { useLyricLanguageDisplay, useTranslatedLyrics } from "./lyssna/translated-lyrics";
import { setWindowActivity, setWindowPosition } from "./lyssna/window-activity";
import { filterWords } from "./lyssna/word-filter";
import { displayLyrics, needsWordSync } from "./word-sync";
import type { AudioAnalysisData } from "./experimental-word-sync";
import { readSettings, saveSettings, settingsEvent, type Settings } from "./settings";
import { channelLabels, SettingsPanel, type BuildOptions } from "./settings-panel";
import { applySettingsReset, takeSettingsReset } from "./settings-reset";
import { appFontStyles, copySpotifyFonts, useLyricSizeStyles } from "./font-settings";
import { downloadTtml, keepTemporaryLyricsFor, listLocalLyrics, lyricsChanged, removeLocalLyrics } from "./local-lyrics";
import { LoadTtml } from "./lyssna/load-ttml";
import { useReviewerSettings } from "./ttml-reviewer";
import { attachBulkLyrics, importLyricFile, loadBulkLyrics } from "./ttml-import";
import {
  clearSourceCache, enabledSources, preloadQueuedLyrics, readLyricsSelection, readMissingSongwriters, refreshLyrics, refreshPublishedLyrics, setSongLyricSource,
  sourceIds, songLyricSource, type SyncVersions,
} from "./lyric-sources";
import { LyricCredits } from "./credits";
import { SongSheetScope } from "./song-sheet";
import { CanvasArtwork, CanvasBackdrop, placeholderArtwork, SpotifyVisualiser, TrackArtwork, useCanvas } from "./spotify-artwork";
import { SeasonalEffects } from "./seasonal-effects";
import { previewNewYear, useWinter } from "./new-year";
import type { SongGimmicks } from "./lyssna-gimmicks";
import { startLyssnaPresence } from "./lyssna-presence";
import { findNowPlaying, findNowPlayingCover, findPlaybarCover, nowPlayingArtistCard, nowPlayingArtwork, nowPlayingCanvas, nowPlayingPeek, placeNowPlayingPreview } from "./now-playing";
import { TrackMetadata } from "./track-metadata";
import { clock, usePlayback, usePlaybackControls, usePosition } from "./playback";
import { LyricsPopout, pictureInPicture } from "./popout";
import { startEnhancements } from "./enhancements";
import { recoverExports } from "./creator/stored-export";
import { startPlaylistRecordings } from "./creator/playlist-recordings";
import { startLocalPlaylistPlayback } from "./enhancements/features/localPlaylistPlayback";
import { closeSpotifyRightSidebar } from "./enhancements/features/disablePeek";
import { closeDevicePicker } from "./enhancements/features/devicePicker";
import { getSetting, lyssnaPerformanceEnabled, subscribeSettings } from "./enhancements/config";
import { startVolumeDragController } from "./enhancements/features/volumeDrag";
import { startPerformanceAdviser } from "./enhancements/features/performanceAdviser";
import { deferMarketplaceCatalog } from "./enhancements/features/marketplaceCatalog";
import { importPluginPreferences } from "./plugin-preferences-import";
import { uploadAsTopbar } from "./upload-as-topbar";
import { playbarViewButtons } from "./playbar-fullscreen";
import { findPlaybarControls, nativePlayPauseButton, playbarSelector } from "./playbar-controls";
import { quickEffects, QuickEffectPicker, SongSourcePicker, type QuickEffectChoice } from "./quick-effects";
import { DJ_COVER, DJInterlude } from "./dj-interlude";
import { readViewSession, saveViewSession, type FullscreenMode } from "./view-session";
import { lyssnaApiNotice, lyssnaInstallReady } from "./lyssna-api";
import { applyRecentApproval, requestLyssnaLyrics, resumeLyssnaRequests } from "./lyssna-provider";
import { InstrumentalAction } from "./instrumental-actions";
import { submitLyssnaTtml, type SubmissionFeedback } from "./lyssna-submission";
import { SubmissionNotice, useSubmissionNotice } from "./submission-notice";
import { FeedbackNotice } from "./feedback-notice";
import { useLocalTrackIsrc } from "./local-track-isrc";
import { useFirstUploadNotice } from "./first-upload-notice";
import { CreatorSurface, type CreatorPlayback } from "./creator/surface";
import { createReviewEditor, matchesReview, useReviewComments, type ReviewEditor, type ReviewOpen, type ReviewPreview } from "./creator/review-editor";
import { ReviewPanel } from "./creator/review-panel";
import { canReview, reviewSubmission, type ReviewSubmission } from "./creator/review-api";
import { ReviewQuoteMenu, reviewQuoteTarget, type ReviewQuoteTarget } from "./creator/review-quote-menu";
import type { ReviewQuote } from "./creator/review-quotes";
import { placeReviewSidebar, resizeReviewSidebar, reviewPanelKind, watchNativeSidebar } from "./creator/review-sidebar";
import { pendingTopbar, reviewTopbar } from "./creator/review-topbar";
import { PendingQueuePanel } from "./sync-queue";
import { WhatsNewPanel } from "./whats-new-panel";
import { whatsNewTopbar } from "./whats-new-topbar";
import { connectionTopbar } from "./connection-status";
import { startWrapped } from "./wrapped-view";
import { currentWrappedCue, subscribeWrappedCue, type WrappedCue } from "./wrapped-playback";
import { preparedWrappedLyrics, wrappedTrackDuration, type WrappedLyricCache } from "./wrapped-lyrics";
import { startLyssnaNotifications } from "./lyssna-notifications";
import { startSubmissionPlaylist } from "./submission-playlist";
import { cachedLyssnaProfile, lyssnaSessionIdentity, subscribeLyssnaAccount } from "./lyssna-account";
import { readActAs } from "./lyssna-act-as";
import { isReviewerNotification } from "./creator/submission-feedback";
import { playbackIsLocal, watchLocalPlayback } from "./spotify-connect";
import { startCreatorRepeatRecovery, useCreatorRepeat } from "./creator/repeat";
import { restoreCreatorPlaybackTransitions } from "./creator/playback-transitions";
import { createSpotifyCapture, type SpotifyCapture } from "./creator/spotify-capture";
import { recordingVolume } from "./creator/recording-volume";
import { clearLegacySpectrogramsOnUpgrade } from "./creator/spectrum-storage";
import { PlaybarRecorder } from "./creator/auto-record";
import { toLyrics } from "./creator/ttml-creator-model";
import { dismissDraft, publishDraftPreview, useDraftPreview } from "./creator/ttml-working";
import { trackLyssnaListens, useLyssnaPlay } from "./lyssna-plays";
import { MotionArtwork, startMotionArtworkPrefetch, useAlbumMotionArtwork, type ReadyMotionCover } from "./motion-artwork";
import { acceptedTerms, startReleaseNotices, startTermsConsent } from "./release-notices";
import { initializeSettingsBadges } from "./settings-badges";
import { discordInvite } from "./support-links";
import fontCss from "./fonts/fonts.css?inline";
import desktopCss from "./lyssna/lyrics.css?inline";
import settingsCss from "./lyssna/settings.css?inline";
import ttmlCss from "./lyssna/load-ttml.css?inline";
import reviewCss from "./creator/review.css?inline";
import whatsNewCss from "./whats-new.css?inline";
import viewCss from "./view.css?inline";
import dropdownCss from "./dropdown.css?inline";
import meterCss from "./creator/recording-meter.css?inline";
import scrollbars from "./scrollbars.css?inline";
import windowDragCss from "./window-drag.css?inline";

const popupGlassAttribute = "data-lyssna-liquid-glass";
const provisionalLyricsDelayMs = 120;
const sidebarStorage = { review: "lyssna-lyrics.review-sidebar-open", "whats-new": "lyssna-lyrics.whats-new-sidebar-open",
  pending: "lyssna-lyrics.pending-sidebar-open" };
type SidebarKind = keyof typeof sidebarStorage;

function useLiveSettings() {
  const [settings, setSettings] = useState(readSettings);
  useEffect(() => {
    const read = () => setSettings(readSettings());
    window.addEventListener(settingsEvent, read);
    read();
    return () => window.removeEventListener(settingsEvent, read);
  }, []);
  return settings;
}

function useTrackLyrics(track: Track | null, duration: number, view: Window, settings: Settings, host: Host,
  { seasonal = false, preloadedLyrics, paused = false }: { seasonal?: boolean; preloadedLyrics?: WrappedLyricCache; paused?: boolean } = {}) {
  const captions = !!preloadedLyrics;
  const [result, setResult] = useState<{ track: Track; sourceKey: string; lyrics?: Lyrics; syncVersions?: SyncVersions; waiting: boolean }>();
  const [season, setSeason] = useState<{ trackId: string; gimmicks: SongGimmicks }>();
  const sourceOrder = enabledSources(settings).join(",");
  const appleSyncPreference = settings.lyrics_apple_sync_preference;
  const displayUncurated = settings.lyrics_display_uncurated;
  const allowLrcRedAi = settings.lrcred_allow_ai_syncs;
  const sourceKey = `${sourceOrder}/${appleSyncPreference}/${displayUncurated}/${allowLrcRedAi}`;
  useEffect(() => {
    if (!track) {
      setResult(undefined);
      return;
    }
    if (paused) return;
    const currentTrack = track;
    const enabled = sourceOrder.split(",").filter((id): id is (typeof sourceIds)[number] => sourceIds.some((source) => source === id));
    let generation = 0;
    let timer = 0;
    let provisionalTimer = 0;
    let retries = 0;
    let lastLyrics: Lyrics | undefined;
    let preference = songLyricSource(currentTrack);
    let foreground = true;
    async function read() {
      view.clearTimeout(timer);
      view.clearTimeout(provisionalTimer);
      const current = ++generation;
      const preferred = preference;
      let unavailable = false;
      let candidate: Lyrics | undefined;
      const lookupDuration = captions ? await wrappedTrackDuration(currentTrack.id, duration) : duration;
      if (generation !== current) return;
      const prepared = current === 1 && preloadedLyrics
        ? await preparedWrappedLyrics(preloadedLyrics, currentTrack, lookupDuration, enabled, {
          preferred, appleSyncPreference, displayUncurated, allowLrcRedAi,
        }) : undefined;
      if (generation !== current) return;
      const { lyrics, syncVersions } = prepared ?? await readLyricsSelection(currentTrack, lookupDuration, enabled, host, {
        preferred, appleSyncPreference, forCaptions: captions, displayUncurated, allowLrcRedAi,
        isCurrent: () => generation === current,
        previousLyrics: lastLyrics,
        onUnavailable: () => { unavailable = true; },
        onGimmicks: seasonal ? (gimmicks) => {
          if (generation === current) setSeason({ trackId: currentTrack.id, gimmicks });
        } : undefined,
        onProvisionalLyrics: !foreground ? undefined : (lyrics) => {
          if (generation !== current) return;
          // Show the best answer that arrived during a single short grace
          // period. Another answer must not restart the delay.
          const first = !candidate;
          candidate = lyrics;
          const showProvisional = () => {
            if (generation !== current) return;
            const ready = candidate;
            setResult(previous => previous?.track === currentTrack && previous.sourceKey === sourceKey && previous.lyrics
              ? previous : { track: currentTrack, sourceKey, lyrics: ready, waiting: true });
          };
          if (captions) showProvisional();
          else if (first) provisionalTimer = view.setTimeout(showProvisional, provisionalLyricsDelayMs);
        },
      }).catch(() => {
        unavailable = true;
        return { lyrics: lastLyrics, syncVersions: undefined };
      });
      if (generation !== current) return;
      foreground = false;
      lastLyrics = lyrics;
      if (diagnosticLoggingEnabled()) logDiagnostic("lyrics", "source-selected", {
        provider: !lyrics ? "none" : ["Apple Music", "Lyssna", "Unison", "lrc.red", "Spotify", "LRCLIB", "Imported TTML"]
          .includes(lyrics.source) ? lyrics.source : "other",
        unavailable, retries,
      });
      view.clearTimeout(provisionalTimer);
      setResult((previous) => previous?.track === currentTrack && previous.sourceKey === sourceKey &&
        previous.lyrics === lyrics && previous.syncVersions?.apple === syncVersions?.apple &&
        previous.syncVersions?.lyssna === syncVersions?.lyssna && !previous.waiting
        ? previous : { track: currentTrack, sourceKey, lyrics, syncVersions, waiting: false });
      if (!captions && !view.document.hidden && navigator.onLine) {
        if (unavailable && retries < 2) {
          retries++;
          timer = view.setTimeout(read, retries === 1 ? 15_000 : 45_000);
        } else if (enabled.includes("lyssna") || enabled.includes("apple") || preferred === "lyssna" || preferred === "apple") {
          if (!unavailable) retries = 0;
          timer = view.setTimeout(read, 60_000);
        }
      }
    }
    function restart(event?: Event) {
      if (event instanceof CustomEvent && Array.isArray(event.detail) && !event.detail.includes(currentTrack.id)) return;
      const nextPreference = songLyricSource(currentTrack);
      const sourceChanged = preference !== nextPreference;
      preference = nextPreference;
      lastLyrics = undefined;
      retries = 0;
      setResult((previous) => {
        const sameTrack = previous?.track === currentTrack && previous.sourceKey === sourceKey ? previous : undefined;
        const syncVersions = sameTrack?.syncVersions;
        if (!captions && sourceChanged && syncVersions && (nextPreference === "apple" || nextPreference === "lyssna")) {
          return { track: currentTrack, sourceKey, lyrics: syncVersions[nextPreference], syncVersions, waiting: false };
        }
        return {
          track: currentTrack, sourceKey, waiting: enabled.length > 0 || !!preference,
          lyrics: captions || (event && !sourceChanged) ? applyRecentApproval(sameTrack?.lyrics) : undefined,
          syncVersions: captions || (event && !sourceChanged) ? syncVersions : undefined,
        };
      });
      foreground = true;
      void read();
    }
    const resume = () => { if (!view.document.hidden) void read(); };
    const reconnect = () => {
      resumeLyssnaRequests();
      resume();
    };
    let account = lyssnaSessionIdentity();
    const stopWatchingAccount = subscribeLyssnaAccount(() => {
      const next = lyssnaSessionIdentity();
      if (account === next) return;
      account = next;
      if (!enabled.includes("apple") && preference !== "apple" &&
        !enabled.includes("lyssna") && preference !== "lyssna") return;
      lastLyrics = undefined;
      retries = 0;
      void read();
    });
    window.addEventListener(lyricsChanged, restart);
    window.addEventListener("online", reconnect);
    window.addEventListener(lyssnaInstallReady, reconnect);
    view.document.addEventListener("visibilitychange", resume);
    restart();
    return () => {
      generation++;
      view.clearTimeout(timer);
      view.clearTimeout(provisionalTimer);
      stopWatchingAccount();
      window.removeEventListener(lyricsChanged, restart);
      window.removeEventListener("online", reconnect);
      window.removeEventListener(lyssnaInstallReady, reconnect);
      view.document.removeEventListener("visibilitychange", resume);
    };
  }, [track, duration, view, host, sourceOrder, sourceKey, appleSyncPreference, displayUncurated, allowLrcRedAi, seasonal, captions, preloadedLyrics, paused]);
  const current = result && result.track === track && result.sourceKey === sourceKey ? result : undefined;
  const sourceSwitch: keyof SyncVersions | undefined = current?.syncVersions &&
    (current.lyrics === current.syncVersions.apple ? "lyssna" : "apple");
  const gimmicks = season?.trackId === track?.id ? season?.gimmicks : undefined;
  return { lyrics: current?.lyrics, waiting: current?.waiting ?? (!!track && !!sourceOrder), sourceSwitch, gimmicks };
}

function WrappedCaptions({ host, uri, preloadedLyrics }: { host: Host; uri: string; preloadedLyrics: WrappedLyricCache }) {
  const { track: nativeTrack, playing } = usePlayback(host);
  const track = nativeTrack?.id === spotifySongKey(uri) ? nativeTrack : null;
  const preferences = useLiveSettings();
  const settings = useMemo(() => ({ ...preferences, lyrics_translations: false }), [preferences]);
  const duration = track ? host.duration() : 0;
  const { lyrics } = useTrackLyrics(track, duration, window, settings, host, { preloadedLyrics });
  const rendered = useRenderedLyrics(lyrics, track?.id, duration, settings, host, settings.experimental_word_sync, false);
  const captions = useMemo(() => rendered && { ...rendered, lines: rendered.lines.filter(line => line.text.trim()) }, [rendered]);
  if (!track || !captions?.synced || captions.instrumental || !captions.lines.length) return null;
  const offset = settings.lyric_offset_ms + (settings.lyric_song_offsets[track.id] ?? 0);
  const fonts = appFontStyles(settings);
  return <div className="wrapped-captions lyssna-lyrics-view" aria-label="Lyrics" style={fonts} data-lyrics-source={captions.source}>
    <WrappedLyricLines key={track.id} host={host} lyrics={captions} playing={playing} offset={offset} settings={settings} />
    <div className="wrapped-lyric-credit"><LyricCredits lyrics={captions} expanded discord={settings.lyrics_discord_usernames} /></div>
  </div>;
}

function WrappedLyricLines({ host, lyrics, playing, offset, settings }: {
  host: Host; lyrics: Lyrics; playing: boolean; offset: number; settings: Settings;
}) {
  const time = usePosition(host, playing) + offset;
  return <LyricsDisplay lyrics={lyrics} positionMs={time} playing={playing} settings={settings} compact captions />;
}

function useRenderedLyrics(lyrics: Lyrics | undefined, trackId: string | undefined, duration: number, settings: Settings,
  host: Host, estimateTiming: boolean, romanizationBelow: boolean, submittedLyrics?: Lyrics) {
  const [analysis, setAnalysis] = useState<{ trackId: string; data: AudioAnalysisData }>();
  const analyse = !!trackId && !!lyrics && estimateTiming && needsWordSync(lyrics, duration);
  useEffect(() => {
    if (!analyse || !trackId) return;
    let active = true;
    void host.analysis(trackId)?.then((data) => {
      if (active && data) setAnalysis({ trackId, data: { track: data.track, segments: data.segments ?? [], beats: data.beats ?? [] } });
    });
    return () => { active = false; };
  }, [host, trackId, analyse]);
  const analysisForTrack = analysis?.trackId === trackId ? analysis?.data : undefined;
  const translated = useTranslatedLyrics(lyrics, settings.lyrics_translations, submittedLyrics);
  const syllables = !settings.experimental_word_sync || !settings.estimate_syllables ? "off"
    : settings.split_existing_words ? "all" : "estimated";
  const timedLyrics = useMemo(() => displayLyrics(translated, estimateTiming, duration, analysisForTrack, syllables),
    [translated, estimateTiming, duration, analysisForTrack, syllables]);
  return filterWords(useLyricLanguageDisplay(timedLyrics, settings, romanizationBelow),
    settings.lyrics_word_filter);
}

function MissingLyrics({ track, host, openCreator, searchAgain, openTtml }: {
  track: Track; host: Host; openCreator?: () => void;
  searchAgain: () => void; openTtml: (trigger: HTMLButtonElement) => void;
}) {
  const [requesting, setRequesting] = useState(false);
  const [requested, setRequested] = useState(false);
  const [markNotice, setMarkNotice] = useState<{ message: string; error?: true }>();
  async function request() {
    setRequesting(true);
    setMarkNotice(undefined);
    try {
      const count = await requestLyssnaLyrics(track);
      setRequested(true);
      setMarkNotice({ message: count === 1 ? "Requested. You’re the first to ask for lyrics." : `Requested. ${count} people want lyrics for this song.` });
    } catch (error) {
      setMarkNotice({ message: error instanceof Error ? error.message : "Couldn’t request lyrics.", error: true });
    } finally {
      setRequesting(false);
    }
  }

  return <div className="lyrics-message lyssna-missing-lyrics">
    <MicVocal aria-hidden="true" />
    <h2 role="status">No lyrics yet</h2>
    <p>Nobody has synced this song yet. Sync it in the TTML Creator, or ask the community on Discord.</p>
    <div className="lyssna-missing-actions">
      {openCreator && <button className="lyssna-missing-action" type="button" onClick={openCreator}>
        <FilePenLine size={18} aria-hidden="true" />
        Open TTML Creator
      </button>}
      <a className="lyssna-missing-action" href={discordInvite} target="_blank" rel="noopener noreferrer">
        <MessagesSquare size={18} aria-hidden="true" />
        Join our Discord
      </a>
    </div>
    <div className="lyssna-missing-links">
      <button type="button" onClick={searchAgain}>Search again</button>
      <span aria-hidden="true">·</span>
      <button type="button" aria-haspopup="dialog" onClick={(event) => openTtml(event.currentTarget)}>Import a lyric file</button>
      {!track.local && <>
        <span aria-hidden="true">·</span>
        <button type="button" onClick={() => void request()} disabled={requesting || requested}>
          {requested ? "Requested" : requesting ? "Requesting…" : "Request lyrics"}</button>
        <InstrumentalAction track={track} host={host}
          notify={(message, error) => setMarkNotice({ message, error: error ? true : undefined })} />
      </>}
    </div>
    {markNotice && <small role={markNotice.error ? "alert" : "status"}>{markNotice.message}</small>}
  </div>;
}

function useLyricSizeDiagnostics(view: Window, size: number, surface: "page" | "cinema" | "popout" | "now-playing") {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => registerDiagnosticSampler(() => {
    const content = root.current;
    if (!content?.isConnected) return;
    const layout = content.querySelector(".lyric-scroll, .gravity-stage");
    const sample = content.querySelector(".gravity-word[data-spawned]:not(.background), .lyric-line:not(.background-vocal) .lyric-main") ??
      content.querySelector(".gravity-line:not(.background-vocal)");
    const style = sample ? view.getComputedStyle(sample) : undefined;
    logDiagnostic("lyrics", "lyric-size-rendered", {
      settingSize: Number.isFinite(size) ? size : undefined,
      surface,
      compact: surface === "now-playing" || !!content.closest(".lyrics-page.narrow"),
      gravity: !!layout?.matches(".gravity-stage"),
      sampleFound: !!style,
      fontSizePx: style ? Number.parseFloat(style.fontSize) : undefined,
      cssLyricSizePx: style ? Number.parseFloat(style.getPropertyValue("--lyric-size")) : undefined,
      lyricsWidth: layout?.clientWidth, lyricsHeight: layout?.clientHeight,
      outerWidth: view.outerWidth, outerHeight: view.outerHeight,
      viewportWidth: view.innerWidth, viewportHeight: view.innerHeight,
      pixelRatio: view.devicePixelRatio, viewportScale: view.visualViewport?.scale,
      fullscreen: !!view.document.fullscreenElement,
    });
  }), [view, size, surface]);
  return root;
}

function TrackLyrics({ track, host, playing, settings, compact = false, view = window, fullView = !compact, duration, lyrics, waiting, localPlayback, visualiser, onReviewQuote, sourceSwitch, wrappedCue, submittedLyrics }: {
  track: Track; host: Host; playing: boolean; settings: Settings; compact?: boolean; view?: Window; fullView?: boolean;
  duration: number; lyrics?: Lyrics; waiting: boolean; localPlayback?: CreatorPlayback;
  visualiser?: RefObject<VisualiserFrame | null>;
  onReviewQuote?(quote: ReviewQuote): void;
  submittedLyrics?: Lyrics;
  sourceSwitch?: keyof SyncVersions;
  wrappedCue?: WrappedCue;
}) {
  const sizeSurface = compact ? "now-playing" : !fullView ? "popout" : view === window ? "page" : "cinema";
  const lyricSizeSample = useLyricSizeDiagnostics(view, settings.lyric_size, sizeSurface);
  const playMarker = useLyssnaPlay(host, track.id, lyrics?.lyssna?.songId, lyrics?.external, playing, view);
  const gravity = fullView && settings.space_gravity && !!lyrics &&
    !lyrics.instrumental && (lyrics.synced || duration > 0);
  const estimateTiming = settings.experimental_word_sync || gravity || (!lyrics?.synced && settings.lyrics_highlighter);
  const rendered = useRenderedLyrics(lyrics, track.id, duration, settings, host, estimateTiming, settings.romanization_below, submittedLyrics);
  const frameConsumer = useRef<((position: number) => boolean) | undefined>(undefined);
  // Only the queue and credits need time while waiting or showing static text.
  const timed = wrappedCue || (rendered?.synced && !rendered.instrumental && rendered.lines.length);
  const position = usePosition(host, playing, view, localPlayback?.read, timed ? 0 : 250, frameConsumer);
  const offset = settings.lyric_offset_ms + (settings.lyric_song_offsets[track.id] ?? 0);
  // Spotify's progress can still report the previous position while a preview seek settles.
  const pendingCue = wrappedCue && performance.now() - wrappedCue.requestedAt < 750 &&
    (position < wrappedCue.positionMs || position > wrappedCue.positionMs + 1000);
  const time = (pendingCue ? wrappedCue.positionMs : position) + offset;
  function seek(ms: number) {
    const target = Math.max(0, Math.min(duration || Infinity, Math.round(ms - offset)));
    if (localPlayback) localPlayback.seek(target);
    else void host.seekLyric(track.id, target).catch(() => host.notifyError("Spotify couldn't seek to this lyric on the active device."));
    return target + offset;
  }
  const [quoteTarget, setQuoteTarget] = useState<ReviewQuoteTarget>();
  useEffect(() => setQuoteTarget(undefined), [onReviewQuote]);
  const [extraWriters, setExtraWriters] = useState<{ trackId: string; lyrics: Lyrics; appleEnabled: boolean; names: string[] }>();
  const appleEnabled = lyrics?.source !== "TTML Creator" && !settings.lyrics_sources_disabled.includes("apple");
  useEffect(() => {
    if (waiting || !lyrics?.lines.length || lyrics.songwriters?.length) return;
    if (lyrics.source === "TTML Creator" && lyrics.songwriters) return;
    let active = true;
    void readMissingSongwriters(track, duration, lyrics, host, appleEnabled).then((names) => {
      if (active && names?.length) setExtraWriters({ trackId: track.id, lyrics, appleEnabled, names });
    }).catch(() => {});
    return () => { active = false; };
  }, [track, duration, host, lyrics, appleEnabled, waiting]);
  const { lyrics_source_order, lyrics_sources_disabled, lyrics_display_uncurated } = settings;
  const nearEnd = playing && !localPlayback && !wrappedCue && duration > 0 &&
    position >= duration - 10_000 && position < duration;
  useEffect(() => {
    if (!nearEnd || view.document.hidden || !navigator.onLine || host.repeat() === "track") return;
    let active = true;
    const timer = view.setTimeout(() => {
      const next = host.upcomingLyrics();
      if (!next || next.id === track.id || view.document.hidden) return;
      void preloadQueuedLyrics(next, host, { lyrics_source_order, lyrics_sources_disabled, lyrics_display_uncurated }, () =>
        active && !view.document.hidden && host.repeat() !== "track" && host.upcomingLyrics()?.id === next.id
      ).catch(() => {});
    }, 350);
    return () => { active = false; view.clearTimeout(timer); };
  }, [nearEnd, host, lyrics_source_order, lyrics_sources_disabled, lyrics_display_uncurated, track.id, view]);
  const fallbackWriters = extraWriters?.trackId === track.id && extraWriters.lyrics === lyrics &&
    extraWriters.appleEnabled === appleEnabled ? extraWriters.names : undefined;
  const queueSecond = fullView && settings.lyrics_up_next && duration > 0 && position >= duration - 30_000
    ? Math.floor(position / 1000) : undefined;
  const upNext = useMemo(() => {
    const upcoming = queueSecond === undefined ? undefined : host.upcoming();
    return upcoming && <div className="lyrics-up-next">
      <button type="button" className="lyrics-up-next-body first" onClick={host.next}>
        <TrackArtwork key={upcoming.image || `${upcoming.title}:${upcoming.artist}`} src={upcoming.image} alternate={upcoming.alternate} />
        <span className="lyrics-up-next-text"><small className="rainbow-text">Up next</small>
          <strong className="lyrics-up-next-title rainbow-text">{upcoming.title}</strong>
          <span className="lyrics-up-next-artist rainbow-text">{upcoming.artist}</span></span>
      </button>
    </div>;
  }, [host, queueSecond, track.id]);
  const nextSync = sourceSwitch === "apple" ? "Apple Music" : "Community";
  const syncPrompt = sourceSwitch && <div className="lyrics-sync-prompt">
    <span className="rainbow-text">{nextSync} Sync is Available!</span>{" "}
    <button className="lyrics-sync-switch rainbow-text" type="button" aria-label={`Switch to ${nextSync} sync`} onClick={() => {
      try { setSongLyricSource(track, sourceSwitch, { revalidate: false }); }
      catch { host.notifyError("Couldn’t save this song’s lyrics source."); }
    }}>Switch?</button>
  </div>;

  if (rendered) {
    const openQuoteMenu = onReviewQuote && ((event: MouseEvent<HTMLElement>) => {
      const target = reviewQuoteTarget(event, rendered);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      setQuoteTarget(target);
    });
    return <div ref={lyricSizeSample} style={{ display: "contents" }} onContextMenu={openQuoteMenu}>
      <span ref={playMarker} hidden />
      {gravity && rendered.synced && rendered.lines.some((line) => line.words.length)
        ? <SpaceGravityLyrics lyrics={rendered} time={time} reduceMotion={settings.reduce_motion}
          rainbow={settings.lyrics_rainbow}
          tuning={settings.lyrics_animator} visualiser={visualiser} onSeek={(ms) => seek(ms - (playing && settings.lyrics_seek_compensation ? 300 : 0))}
          wordDensity={settings.gravity_word_density}
          maxRotation={settings.gravity_max_rotation}
          rotationSpeed={settings.gravity_rotation_speed / 100}
          bounceWords={settings.gravity_bounce}
          currentLineOnly={settings.gravity_current_line}
          highlighter={settings.lyrics_highlighter ? markerColour(settings.lyrics_highlighter_color) : undefined}
          linkWidth={settings.gravity_links ? settings.gravity_link_width / 100 : 0}
          credits={<div className={upNext ? "lyric-credits-row" : undefined}>
            <div className="gravity-credit-details">
              <WriterCredits names={rendered.songwriters?.length ? rendered.songwriters : fallbackWriters ?? []} />
              <LyricCredits lyrics={rendered} expanded discord={settings.lyrics_discord_usernames}>
                {settings.lyrics_pinned_footer !== "off" && syncPrompt}
              </LyricCredits>
            </div>
            {upNext}
          </div>} />
        : <LyricsDisplay lyrics={rendered} positionMs={time} playing={playing} settings={settings}
          frameConsumer={wrappedCue ? undefined : frameConsumer} offset={offset} provisional={waiting}
          onSeek={seek} compact={compact} writers={fallbackWriters} upNext={upNext} syncPrompt={syncPrompt}
          reviewQuotes={!!onReviewQuote} followCue={wrappedCue} />}
      {onReviewQuote && quoteTarget && <ReviewQuoteMenu target={quoteTarget} view={view}
        close={() => setQuoteTarget(undefined)} onQuote={onReviewQuote} />}
    </div>;
  }
  if (waiting && settings.lyrics_skeleton) return <LyricsSkeleton />;
  if (!waiting && !settings.lyrics_no_lyrics_notice) return null;
  return <div className="lyrics-message" role="status" data-rainbow-lyrics={rainbowMode(settings.lyrics_rainbow, settings.reduce_motion)}><MicVocal />
    <h2 className="rainbow-text">{waiting ? "Finding lyrics…" : "Lyrics unavailable"}</h2>
  </div>;
}

type NowPlayingMode = "preview" | "expanded" | "collapsed";
const nowPlayingModeKey = "lyssna-lyrics.v1.now-playing-mode";

function NowPlayingCard({ host, panel, open, expand }: {
  host: Host; panel: HTMLElement; open: () => void; expand: (expanded: boolean) => void;
}) {
  const { track, playing } = usePlayback(host);
  const { settings } = useReviewerSettings(useLiveSettings(), track?.id);
  const duration = host.duration();
  const winterEnabled = !!track && !settings.lyrics_hide_npv && settings.lyrics_snowfall &&
    (settings.lyrics_snow_frost || settings.lyrics_snow_glow);
  const data = useTrackLyrics(settings.lyrics_hide_npv ? null : track, duration, window, settings, host,
    { seasonal: winterEnabled && !settings.lyrics_snow_all });
  const winter = useWinter(window, winterEnabled, settings.lyrics_snow_all, data.gimmicks?.winter);
  const hasLyrics = !!data.lyrics?.lines.length && !data.lyrics.instrumental;
  const replaceNative = !settings.lyrics_hide_npv && (hasLyrics || data.waiting);
  useLayoutEffect(() => {
    panel.classList.toggle("lyssna-npv-replace-lyrics", replaceNative);
  }, [panel, replaceNative]);

  if (!track || settings.lyrics_hide_npv || data.lyrics?.instrumental || (!hasLyrics && settings.lyrics_hide_npv_empty)) return null;
  return <NowPlayingLyrics key={track.id} track={track} playing={playing} settings={settings} host={host} open={open} expand={expand}
    duration={duration} lyrics={data.lyrics} waiting={data.waiting} hasLyrics={hasLyrics} winter={winter} />;
}

function NowPlayingLyrics({ track, playing, settings, host, open, expand, duration, lyrics, waiting, hasLyrics, winter }: {
  track: Track; playing: boolean; settings: Settings; host: Host; open: () => void; expand: (expanded: boolean) => void;
  duration: number; lyrics?: Lyrics; waiting: boolean; hasLyrics: boolean; winter: boolean;
}) {
  const fonts = appFontStyles(settings);
  const lyricSizeStyles = useLyricSizeStyles(window, settings.lyric_size, true);
  const wrappedCue = useSyncExternalStore(subscribeWrappedCue, () => currentWrappedCue(host, track.id));
  const [mode, setMode] = useState<NowPlayingMode>(() => {
    const saved = localStorage.getItem(nowPlayingModeKey);
    return saved === "expanded" || saved === "collapsed" ? saved : "preview";
  });
  const expanded = mode === "expanded" && hasLyrics;
  const collapsed = mode === "collapsed";

  useLayoutEffect(() => {
    if (!expanded) return;
    expand(true);
    return () => expand(false);
  }, [expand, expanded]);

  function change(next: NowPlayingMode) {
    localStorage.setItem(nowPlayingModeKey, next);
    setMode(next);
  }

  const expandLabel = expanded ? "Exit expanded lyrics" : "Expand lyrics";
  const collapseLabel = collapsed ? "Show lyrics" : "Collapse lyrics";
  return <aside className={`lyssna-now-playing-card lyric-preview${expanded ? " expanded" : ""}${collapsed ? " collapsed" : ""}${settings.reduce_motion ? " reduce-motion" : ""}`}
    aria-label="Lyssna Lyrics preview" data-has-lyrics={hasLyrics || undefined}
    data-frost={winter && settings.lyrics_snow_frost || undefined}
    data-icy-glow={winter && settings.lyrics_snow_glow || undefined}
    style={{ ...fonts, ...lyricSizeStyles } as CSSProperties}>
    <header>
      <h2>Lyrics</h2>
      <div className="lyssna-now-playing-actions">
        <button type="button" className="lyric-card-control" aria-label="Open lyrics" title="Open lyrics" onClick={open}><PanelLeftOpen size={18} /></button>
        <button type="button" className="lyric-card-control" aria-label={expandLabel} title={expandLabel} aria-pressed={expanded}
          disabled={!hasLyrics} onClick={() => change(expanded ? "preview" : "expanded")}>
          {expanded ? <FoldVertical size={18} /> : <UnfoldVertical size={18} />}
        </button>
        <button type="button" className="lyric-card-control lyric-card-toggle" aria-label={collapseLabel} title={collapseLabel}
          aria-expanded={!collapsed} onClick={() => change(collapsed ? "preview" : "collapsed")}><ChevronUp size={18} /></button>
      </div>
    </header>
    {!collapsed && <div className="lyssna-now-playing-lines" data-scroll-size-contained=""><TrackLyrics track={track} host={host}
      playing={playing} settings={settings} compact duration={duration} lyrics={lyrics} waiting={waiting}
      wrappedCue={wrappedCue} /></div>}
  </aside>;
}

function NowPlayingBackdrop({ host, panel }: { host: Host; panel: HTMLElement }) {
  const { track, playing } = usePlayback(host);
  const { settings } = useReviewerSettings(useLiveSettings(), track?.id);
  const enabled = !!track?.cover && settings.npv_ambience;
  const canvas = useMemo(() => () => nowPlayingCanvas(panel), [panel]);

  useLayoutEffect(() => {
    if (!enabled) return;
    panel.classList.add("lyssna-npv-ambient-panel");
    return () => panel.classList.remove("lyssna-npv-ambient-panel");
  }, [enabled, panel]);

  return enabled && <Ambience image={track?.cover} animate={playing} reduceMotion={settings.reduce_motion}
    brightness={settings.lyrics_background_brightness} followCanvas={canvas} followMotion={settings.apple_animated_artwork !== "off" && !settings.reduce_motion} />;
}

function SpotifyMotionCovers({ host, playbar, sidebar }: { host: Host; playbar?: HTMLElement; sidebar?: HTMLElement }) {
  const { track, playing } = usePlayback(host, true);
  const target = sidebar ?? playbar;
  const cover = useAlbumMotionArtwork(track, !!target);
  // Keep the decoder in the sidebar so its ambience can sample the same video.
  return target ? createPortal(<MotionArtwork cover={cover} playing={playing}
    mirror={sidebar ? playbar : undefined} />, target) : null;
}

function spotifyMotionCovers(host: Host) {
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

type DetachedPreview = { playback?: CreatorPlayback };

function PopoutView({ host, view, close, preview }: { host: Host; view: Window; close: () => void; preview?: DetachedPreview }) {
  const { track, playing: spotifyPlaying, narrating } = usePlayback(host, true);
  const draft = useDraftPreview(preview && track ? spotifySongUri(track.id) : undefined, true)?.lyrics;
  const localPlayback = preview?.playback?.trackId === track?.id ? preview?.playback : undefined;
  const playing = localPlayback?.playing ?? spotifyPlaying;
  const preferences = useLiveSettings();
  const { settings } = useReviewerSettings(preferences, track?.id, draft ? preferences.ttml_reviewer !== "off" : undefined);
  const duration = host.duration();
  const data = useTrackLyrics(track, duration, view, settings, host, { paused: !!draft });
  return <LyricsPopout host={host} view={view} close={close} track={track} playing={playing} settings={settings}
    narrating={narrating} localPlayback={localPlayback} draft={!!draft}>
    {track && <TrackLyrics key={track.id} track={track} host={host} playing={playing} settings={settings} view={view}
      fullView={false} duration={duration} lyrics={draft ?? data.lyrics} waiting={!draft && data.waiting} localPlayback={localPlayback} />}
  </LyricsPopout>;
}

function clearPointerFocus({ currentTarget }: { currentTarget: HTMLInputElement }) {
  delete currentTarget.dataset.pointerFocus;
}

const rangeFocus = {
  onPointerDown({ currentTarget }: { currentTarget: HTMLInputElement }) { currentTarget.dataset.pointerFocus = ""; },
  onKeyDown: clearPointerFocus,
  onBlur: clearPointerFocus,
};

// Keep the progress clock out of the artwork, volume and transport controls.
function FullscreenSeek({ host, playing, view, trackId, localPlayback, narrating }: {
  host: Host; playing: boolean; view: Window; trackId?: string; localPlayback?: CreatorPlayback; narrating: boolean;
}) {
  const position = usePosition(host, playing, view, localPlayback?.read, 1000 / 30);
  const seek = localPlayback?.seek ?? host.seek;
  const duration = host.duration();
  const [seeking, setSeeking] = useState<number>();
  const pendingSeek = useRef<number | undefined>(undefined);
  const seekInput = useRef<HTMLInputElement>(null);
  function finishSeek(commit = true) {
    const target = pendingSeek.current;
    pendingSeek.current = undefined;
    setSeeking(undefined);
    if (commit && target !== undefined) seek(target);
  }
  useLayoutEffect(() => {
    pendingSeek.current = undefined;
    setSeeking(undefined);
  }, [trackId]);
  useLayoutEffect(() => {
    const page = seekInput.current?.closest<HTMLElement>(".lyrics-page");
    if (seeking === undefined || !page) return;
    page.dataset.seeking = "true";
    return () => { delete page.dataset.seeking; };
  }, [seeking !== undefined]);
  const elapsed = Math.min(seeking ?? position, duration);
  const total = clock(duration);
  return <>
    <div className="lyrics-glass-seek">
      <span className="lyrics-glass-fill" aria-hidden="true" style={{ translate: `${elapsed / Math.max(1, duration) * 100 - 100}%` }} />
      <input ref={seekInput} aria-label="Seek position" type="range" min={0} max={duration || 1} {...rangeFocus}
        disabled={narrating || !duration} value={elapsed}
        onChange={(event) => {
          pendingSeek.current = event.target.valueAsNumber;
          setSeeking(pendingSeek.current);
        }}
        onPointerDown={(event) => {
          rangeFocus.onPointerDown(event);
          event.currentTarget.setPointerCapture(event.pointerId);
          setSeeking(position);
        }}
        onPointerUp={(event) => { finishSeek(); event.currentTarget.blur(); }}
        onPointerCancel={() => finishSeek(false)}
        onKeyUp={() => finishSeek()}
        onBlur={(event) => { clearPointerFocus(event); finishSeek(); }} />
    </div>
    <div className="lyrics-fullscreen-times"><time>{clock(elapsed)}</time><time>{total}</time></div>
  </>;
}

function FullscreenControls({ host, capture, playing, settings, view, trackId, narrating, localPlayback, renderCover, details, coverOnly }: {
  host: Host; capture: SpotifyCapture; playing: boolean; settings: Settings; view: Window; trackId?: string; narrating: boolean; localPlayback?: CreatorPlayback;
  renderCover?: (controls: ReactNode) => ReactElement; details?: ReactNode; coverOnly: boolean;
}) {
  const { liked, shuffle, repeat, canJumpDJ, activate, cycleRepeat } = usePlaybackControls(host, trackId, true);
  const likeLabel = liked ? "Remove from Liked Songs" : "Save to Liked Songs";
  const [volume, setVolume] = useState(host.volume);
  const volumeLocked = useSyncExternalStore(capture.subscribe, () => !!capture.state().volumeLocked);
  const displayedVolume = volumeLocked ? host.lockedVolume() ?? recordingVolume : volume;
  const audible = useRef(volume || 0.5);
  const volumeWrite = useRef<{ timer?: number; level?: number; lastWrite: number }>({ lastWrite: -Infinity });
  function flushVolume() {
    const pending = volumeWrite.current;
    view.clearTimeout(pending.timer);
    pending.timer = undefined;
    if (pending.level === undefined) return;
    const level = pending.level;
    pending.level = undefined;
    if (host.lockedVolume() !== undefined) return;
    pending.lastWrite = view.performance.now();
    host.setVolume(level);
  }
  useEffect(() => {
    if (volumeLocked) volumeWrite.current.lastWrite = -Infinity;
    const unwatch = host.watchVolume((level) => {
      const pending = volumeWrite.current;
      if (pending.level !== undefined || view.performance.now() - pending.lastWrite < 150) return;
      if (!volumeLocked && level > 0) audible.current = level;
      setVolume(level);
    });
    return () => { unwatch(); flushVolume(); };
  }, [host, view, volumeLocked]);
  function changeVolume(level: number) {
    if (host.lockedVolume() !== undefined) return;
    if (level > 0) audible.current = level;
    setVolume(level);
    const pending = volumeWrite.current;
    pending.level = level;
    const delay = 100 - (view.performance.now() - pending.lastWrite);
    if (delay <= 0) flushVolume();
    else pending.timer ??= view.setTimeout(flushVolume, delay);
  }
  const volumeSlider = settings.fullscreen_volume !== "off" && (
    <div className={`lyrics-fullscreen-volume ${renderCover ? settings.fullscreen_volume : "below"}`}>
      <div className="lyrics-volume-pill" data-level={displayedVolume <= 0 ? "muted" : displayedVolume < 0.5 ? "low" : "high"}
        data-recording-locked={volumeLocked || undefined} title={volumeLocked ? `Volume is locked at ${Math.round(displayedVolume * 100)}% while recording` : undefined}
        style={{ "--range": `${displayedVolume * 100}%` } as CSSProperties}>
        <span className="lyrics-volume-fill" aria-hidden="true" />
        <input aria-label="Volume" type="range" min={0} max={1} step={0.01} {...rangeFocus}
          value={displayedVolume} disabled={volumeLocked} onChange={(event) => changeVolume(event.target.valueAsNumber)}
          onPointerUp={(event) => event.currentTarget.blur()} onPointerCancel={flushVolume} onKeyUp={flushVolume}
          onBlur={(event) => { clearPointerFocus(event); flushVolume(); }} />
        <button className="lyrics-volume-icon" type="button" aria-label={displayedVolume ? "Mute" : "Unmute"} disabled={volumeLocked}
          onClick={() => { changeVolume(volume ? 0 : audible.current); flushVolume(); }}><FullscreenVolumeIcon /></button>
      </div>
    </div>
  );
  const always = settings.fullscreen_always_show;
  const timeChars = { "--time-chars": clock(host.duration()).length } as CSSProperties;
  const seekPart = <FullscreenSeek host={host} playing={playing} view={view} trackId={trackId}
    localPlayback={localPlayback} narrating={narrating} />;
  const heart = trackId && <button type="button" className={`icon-button lyrics-fullscreen-like${liked ? " is-saved" : ""}`}
    title={likeLabel} aria-label={likeLabel} aria-pressed={liked}
    onClick={activate(host.toggleLiked)}><FullscreenHeartIcon /></button>;
  const transport = <>
    <button type="button" className={`icon-button lyrics-fullscreen-shuffle${shuffle ? " active" : ""}`}
      title="Shuffle" aria-label="Shuffle" aria-pressed={shuffle} onClick={activate(host.toggleShuffle)}><FullscreenShuffleIcon /></button>
    <button type="button" className="icon-button lyrics-fullscreen-skip" aria-label="Previous" onClick={host.previous}><SkipPreviousIcon /></button>
    <button type="button" className="icon-button lyrics-fullscreen-play" aria-label={playing ? "Pause" : "Play"} onClick={localPlayback?.toggle ?? host.toggle}>
      {playing ? <FullscreenPauseIcon /> : <FullscreenPlayIcon />}
    </button>
    <button type="button" className="icon-button lyrics-fullscreen-skip" aria-label="Next" onClick={host.next}><SkipNextIcon /></button>
    <button type="button" className={`icon-button lyrics-fullscreen-repeat${repeat !== "off" ? " active" : ""}`}
      title={`Repeat (${repeat})`} aria-label={`Repeat (${repeat})`} aria-pressed={repeat !== "off"}
      onClick={activate(cycleRepeat)}><FullscreenRepeatIcon one={repeat === "track"} /></button>
    {canJumpDJ && <button type="button" className="icon-button lyssna-dj" title="Change the DJ mix"
      aria-label="Change the DJ mix" onClick={activate(host.jumpDJ)}><Disc3 /></button>}
  </>;
  const seekOutside = renderCover && (coverOnly || always === "time" || always === "both");
  const transportOutside = renderCover && (coverOnly || always === "controls" || always === "both");
  const controls = <div className="lyrics-fullscreen-controls" style={timeChars}>
    {!seekOutside && seekPart}
    <div className="lyrics-fullscreen-buttons">{heart}{!transportOutside && transport}</div>
    {volumeSlider}
  </div>;
  return renderCover ? <>
    {renderCover(controls)}
    {seekOutside && <div className="lyrics-fullscreen-controls lyrics-outside-controls outside-seek" style={timeChars}>{seekPart}</div>}
    {details}
    {transportOutside && <div className="lyrics-fullscreen-controls lyrics-outside-controls outside-transport">
      <div className="lyrics-fullscreen-buttons">{transport}</div>
    </div>}
  </> : controls;
}

type FullscreenRequest = { mode: FullscreenMode };
const noReviewSubscription = () => () => {};
const noReviewDraft = () => undefined;
type SettingsRequest = { page: "settings" | "storage"; trigger?: HTMLElement | null };

function requestDisplayFullscreen(parent: HTMLElement, onError?: () => void) {
  if (parent.matches(":fullscreen")) return;
  if (!parent.ownerDocument.fullscreenEnabled) {
    onError?.();
    return;
  }
  parent.tabIndex = -1;
  void parent.requestFullscreen({ navigationUI: "hide" })
    .then(() => parent.focus({ preventScroll: true }))
    .catch(() => onError?.());
}

function isFullscreenShortcut(event: KeyboardEvent) {
  if (event.key.toLowerCase() !== "f" || event.defaultPrevented || event.repeat || event.isComposing ||
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  return !event.composedPath().some(target => {
    const element = target as HTMLElement;
    return element.isContentEditable || element.matches?.("input, textarea, select, [role='textbox'], [role='combobox'], dialog, [role='dialog'], [role='menu']");
  });
}

function LyricsView({ host, options, close, parent, view = window, fullscreenRequest, settingsRequest,
  openCreator, closeCreator, reviewEditor, reviewPreview, onDismissReviewPreview, onSidebarCover, onRecordingPlayback,
  onEnterImmersive, onFullscreenChange, capture, detachedPreview }: {
  host: Host; options: BuildOptions; close: () => void; parent: HTMLElement; view?: Window;
  capture: SpotifyCapture;
  fullscreenRequest?: FullscreenRequest;
  settingsRequest?: SettingsRequest;
  openCreator?(): void;
  closeCreator?(): void;
  reviewEditor?: ReviewEditor;
  reviewPreview?: ReviewPreview;
  onDismissReviewPreview?(): void;
  onSidebarCover?(cover?: string): void;
  onRecordingPlayback?(playback?: CreatorPlayback): void;
  onEnterImmersive?(): void;
  onFullscreenChange?(mode: FullscreenMode | undefined, remember: boolean): void;
  detachedPreview?: DetachedPreview;
}) {
  const externalCinema = view !== window;
  const { track, playing: spotifyPlaying, narrating } = usePlayback(host, true);
  const preferences = useLiveSettings();
  const [settingsPage, setSettingsPage] = useState<"settings" | "storage">();
  const showSettings = !!settingsPage;
  const [showTtml, setShowTtml] = useState(false);
  const showCreator = !!closeCreator;
  const trackId = track?.id;
  const [creatorTrackId, setCreatorTrackId] = useState<string>();
  const [creatorPlayback, setCreatorPlayback] = useState<CreatorPlayback>();
  const [dismissedDetachedUri, setDismissedDetachedUri] = useState<string>();
  const [showingOriginal, setShowingOriginal] = useState(false);
  const draftUri = trackId && !showCreator ? spotifySongUri(trackId) : undefined;
  const workingDraft = useDraftPreview(detachedPreview && dismissedDetachedUri === draftUri ? undefined : draftUri, !!detachedPreview);
  // Creator already compared this draft with its source before publishing it.
  // Render it immediately, even when no provider result has been cached.
  const savedPreview = workingDraft?.lyrics;
  const draftSubmission = workingDraft?.submittedLyrics;
  const duration = host.duration();
  const review = reviewPreview?.uri === draftUri ? reviewPreview : undefined;
  const editorDraft = useSyncExternalStore(
    review ? reviewEditor?.subscribe ?? noReviewSubscription : noReviewSubscription,
    reviewEditor?.draft ?? noReviewDraft,
  );
  const currentReviewDraft = review && !review.exact && editorDraft?.uri === review.uri &&
    editorDraft.submission.id === review.submission.id && editorDraft.submission.revision === review.submission.revision
    ? editorDraft : undefined;
  const editedReviewLines = currentReviewDraft?.submission.changed ? currentReviewDraft.lines : undefined;
  const reviewWriters = currentReviewDraft?.songwriters;
  const editedReview = useMemo(() => editedReviewLines && toLyrics(editedReviewLines, reviewWriters), [editedReviewLines, reviewWriters]);
  const reviewLyrics = editedReview?.lines.length ? editedReview : review?.lyrics;
  const submittedLyrics = review?.lyrics ?? draftSubmission;
  const preview = reviewLyrics ?? savedPreview;
  const draft = showingOriginal ? undefined : preview;
  const displayedSongDraft = !detachedPreview && savedPreview && !reviewLyrics ? workingDraft?.songDraft : undefined;
  useLayoutEffect(() => {
    if (displayedSongDraft) return reviewEditor?.showSongDraftPreview(displayedSongDraft);
  }, [displayedSongDraft, reviewEditor]);
  const onReviewQuote = useReviewComments(reviewEditor, draft ? draftUri : undefined,
    review?.submission ?? (editorDraft?.uri === draftUri ? editorDraft?.submission : undefined));
  const [reviewerOverride, setReviewerOverride] = useState<boolean>();
  const draftReviewer = preview ? reviewerOverride ?? (preferences.ttml_reviewer !== "off") : undefined;
  const { settings, active: reviewerMode } = useReviewerSettings(preferences, trackId, draftReviewer);
  const keepCreator = !!preview && (preferences.ttml_creator || !!reviewLyrics) && !!trackId && creatorTrackId === trackId;
  const reviewing = !showCreator && (!showingOriginal || !!submittedLyrics) && !!trackId && (reviewerMode || !!review);
  const creatorRepeat = !!reviewEditor && (showCreator || (keepCreator && !showingOriginal));
  useCreatorRepeat(host, host.notifyError, reviewing || creatorRepeat, reviewing ? trackId : undefined);
  const attachedPlayback = (showCreator || keepCreator) && creatorPlayback?.trackId === trackId ? creatorPlayback : undefined;
  const detachedPlayback = detachedPreview?.playback?.trackId === trackId ? detachedPreview?.playback : undefined;
  const localPlayback = attachedPlayback ?? detachedPlayback;
  useEffect(() => {
    if (!onRecordingPlayback || !attachedPlayback) return;
    onRecordingPlayback(attachedPlayback);
    return () => onRecordingPlayback(undefined);
  }, [attachedPlayback, onRecordingPlayback]);
  const playing = localPlayback?.playing ?? spotifyPlaying;
  const visualiser = useRef<VisualiserFrame | null>(null);
  const showVisualiser = settings.lyrics_visualiser && settings.lyrics_visualiser_opacity > 0 && !settings.reduce_motion && !narrating;
  useLayoutEffect(() => setReviewerOverride(undefined), [draftUri, preferences.ttml_reviewer]);
  useLayoutEffect(() => setShowingOriginal(false), [trackId, reviewPreview, submittedLyrics, showCreator]);
  useLayoutEffect(() => {
    if (showCreator) setCreatorTrackId(trackId);
    else if (!keepCreator) setCreatorTrackId(undefined);
  }, [keepCreator, showCreator, trackId]);
  const [fullscreenMode, setFullscreenMode] = useState(fullscreenRequest?.mode);
  const [displayFullscreen, setDisplayFullscreen] = useState(() => parent.matches(":fullscreen"));
  const fullscreen = externalCinema ? displayFullscreen : !!fullscreenMode;
  const cinemaFullscreen = fullscreenMode === "cinema" && !displayFullscreen;
  const resumeDisplay = !externalCinema && fullscreenMode === "display" && !displayFullscreen && preferences.fullscreen_remember_state;
  const immersive = fullscreen || externalCinema;
  const previewLyrics = showingOriginal ? submittedLyrics : draft;
  const displayedPreview = useMemo(() => previewLyrics && submittedLyrics
    ? { ...previewLyrics, credit: "Lyssna Reviews" } : previewLyrics, [previewLyrics, submittedLyrics]);
  const foundLyrics = useTrackLyrics(track, duration, view, preferences, host, {
    seasonal: preferences.lyrics_snowfall && !showCreator,
    paused: !!displayedPreview,
  });
  const lyrics = displayedPreview ?? foundLyrics.lyrics;
  const winter = useWinter(view, !!track && !narrating && !showCreator && settings.lyrics_snowfall,
    settings.lyrics_snow_all, foundLyrics.gimmicks?.winter);
  const waiting = !displayedPreview && foundLyrics.waiting;
  const missing = !lyrics && !waiting;
  const instrumental = !!lyrics?.instrumental;
  const coverOnly = !!track && (instrumental || (immersive && missing));
  const localIsrc = useLocalTrackIsrc(track, duration, host, showTtml);
  const [leaving, setLeaving] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [notice, setNotice] = useState("");
  const { notice: submission, show: showSubmissionNotice } = useSubmissionNotice(view);
  const [artistHeader, setArtistHeader] = useState<{ uri: string; url: string }>();
  const [albumYear, setAlbumYear] = useState<{ uri: string; year: string }>();
  const timer = useRef<number>(0);
  const exitingDisplay = useRef(false);
  const resumeAfterReopen = useRef(true);
  const toolsTimer = useRef<number>(0);
  const lyricsPage = useRef<HTMLElement>(null);
  const draftBanner = useRef<HTMLDivElement>(null);
  const showDraftBanner = !showCreator && !!track && !narrating && !!preview;
  useLayoutEffect(() => {
    const page = lyricsPage.current;
    const banner = draftBanner.current;
    if (!showDraftBanner || immersive || !page || !banner) return;

    let play: HTMLElement | undefined;
    let frame = 0;
    const align = () => {
      const playbar = view.document.querySelector(playbarSelector);
      const button = playbar?.querySelector<HTMLElement>(nativePlayPauseButton) ?? undefined;
      if (play !== button) {
        resize.disconnect();
        resize.observe(page);
        if (playbar) resize.observe(playbar);
        if (button?.parentElement) resize.observe(button.parentElement);
        if (button) resize.observe(button);
        play = button;
      }
      const bounds = page.getBoundingClientRect();
      const target = play?.getBoundingClientRect();
      if (bounds.width && target?.width && target.height) {
        const center = (target.left + target.width / 2 - bounds.left) / bounds.width;
        banner.style.setProperty("--draft-banner-center", `${center * 100}%`);
      } else banner.style.removeProperty("--draft-banner-center");
    };
    const resize = new ResizeObserver(align);
    resize.observe(page);
    const mutations = new MutationObserver(() => {
      if (play?.isConnected || frame) return;
      frame = view.requestAnimationFrame(() => { frame = 0; align(); });
    });
    mutations.observe(view.document.body, { childList: true, subtree: true });
    view.addEventListener("resize", align);
    align();
    return () => {
      view.cancelAnimationFrame(frame);
      view.removeEventListener("resize", align);
      mutations.disconnect();
      resize.disconnect();
      banner.style.removeProperty("--draft-banner-center");
    };
  }, [view, showDraftBanner, immersive]);
  const swapStart = useRef<Map<HTMLElement, DOMRect> | null>(null);
  const swapAnimations = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const before = swapStart.current;
    swapStart.current = null;
    if (!before) return;
    for (const animation of swapAnimations.current) animation.cancel();
    const distances = Array.from(before, ([element, previous]) => {
      const next = element.getBoundingClientRect();
      return { element, x: previous.left - next.left, y: previous.top - next.top };
    });
    swapAnimations.current = distances.filter(({ element, x, y }) => element.isConnected && (x || y))
      .map(({ element, x, y }) => element.animate([
        { translate: `${x}px ${y}px`, composite: "add" },
        { translate: "0px 0px", composite: "add" },
      ], { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }));
  }, [settings.lyrics_artwork_right]);
  useEffect(() => () => swapAnimations.current.forEach((animation) => animation.cancel()), []);
  const quickToolbar = useRef<HTMLDivElement>(null);
  const quickPickerTrigger = useRef<HTMLButtonElement>(null);
  const sourcePickerId = useId();
  const [quickPicker, setQuickPicker] = useState<QuickEffectChoice | { id: "lyrics-source"; trackId: string }>();
  const shownQuickPicker = !showSettings && !showCreator && !showTtml && quickPicker &&
    (quickPicker.id === "lyrics-source" ? quickPicker.trackId === trackId : settings.pinned_lyric_effects.includes(quickPicker.id))
    ? quickPicker : undefined;
  const showSourcePicker = shownQuickPicker?.id === "lyrics-source";
  const creatorPage = useRef<HTMLDivElement>(null);
  const ttmlTrigger = useRef<HTMLButtonElement>(null);
  const settingsTrigger = useRef<HTMLElement | undefined>(undefined);

  function closeSettings() {
    setNotice("");
    setSettingsPage(undefined);
    const trigger = settingsTrigger.current;
    settingsTrigger.current = undefined;
    if (trigger) view.requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
  }
  function closeQuickPicker() {
    const trigger = quickPickerTrigger.current;
    setQuickPicker(undefined);
    view.requestAnimationFrame(() => {
      if (quickPickerTrigger.current === trigger && trigger?.getAttribute("aria-expanded") === "false") {
        trigger.focus({ preventScroll: true });
      }
    });
  }
  useEffect(() => {
    if (!quickPicker) return;
    if (!shownQuickPicker) {
      setQuickPicker(undefined);
      return;
    }
    const dismiss = (event: PointerEvent) => {
      if (quickToolbar.current && !event.composedPath().includes(quickToolbar.current)) setQuickPicker(undefined);
    };
    view.document.addEventListener("pointerdown", dismiss, true);
    return () => view.document.removeEventListener("pointerdown", dismiss, true);
  }, [quickPicker, shownQuickPicker, view]);
  useLayoutEffect(() => { if (lyricsPage.current) lyricsPage.current.inert = showTtml; }, [showTtml, showCreator]);
  useLayoutEffect(() => { if (creatorPage.current) creatorPage.current.inert = showSettings || showTtml; }, [showSettings, showTtml, showCreator, keepCreator]);
  useLayoutEffect(() => {
    if (!settingsRequest) return;
    setNotice("");
    setShowTtml(false);
    settingsTrigger.current = settingsRequest.trigger ?? undefined;
    setSettingsPage(settingsRequest.page);
  }, [settingsRequest]);
  useEffect(() => {
    if (!showCreator) return;
    setSettingsPage(undefined);
    setShowTtml(false);
  }, [showCreator]);
  const fonts = appFontStyles(settings);
  const lyricSizeStyles = useLyricSizeStyles(view, settings.lyric_size);
  const [failedCover, setFailedCover] = useState<{ trackId: string; url: string }>();
  const trackCover = track?.cover;
  const cover = failedCover?.trackId === trackId && failedCover?.url === trackCover ? undefined : trackCover;
  const placeholder = useMemo(() => trackId && !cover ? placeholderArtwork(view.document) : undefined, [trackId, cover, view]);
  const artwork = narrating ? DJ_COVER : cover || placeholder;
  const { confirmFirstUpload, firstUploadNotice } = useFirstUploadNotice(fonts, settings.liquid_glass);
  const coverColour = useArtworkColor(artwork);
  const hideArtwork = settings.lyrics_hide_artwork && !coverOnly;
  const instrumentalCanvasAllowed = instrumental && !narrow && !settings.lyrics_hide_artwork &&
    !settings.reduce_motion && !view.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canvasEnabled = settings.canvas_lyrics && !hideArtwork && (!coverOnly || instrumentalCanvasAllowed);
  const canvasInfo = useCanvas(host, track?.id, canvasEnabled);
  const [unavailableCanvas, setUnavailableCanvas] = useState<CanvasInfo>();
  const [unavailableMotion, setUnavailableMotion] = useState<ReadyMotionCover>();
  const spotifyCanvas = canvasInfo === unavailableCanvas ? undefined : canvasInfo;
  const appleCanvas = settings.apple_animated_artwork === "canvas" && canvasEnabled;
  const appleCover = settings.apple_animated_artwork === "cover" && !hideArtwork;
  const motion = useAlbumMotionArtwork(track,
    !showCreator && !narrating && (appleCanvas || appleCover) && !settings.reduce_motion && !spotifyCanvas, view);
  const displayedCanvas = spotifyCanvas ?? (appleCanvas && motion.state === "ready" && motion !== unavailableMotion ? motion : undefined);
  const canvasUnavailable = useCallback((info: CanvasInfo | ReadyMotionCover) => {
    if ("state" in info) setUnavailableMotion(info);
    else setUnavailableCanvas(info);
  }, []);
  const canvas = instrumental ? undefined : displayedCanvas;
  const instrumentalCanvas = instrumental ? displayedCanvas : undefined;
  const [canvasVideo, setCanvasVideo] = useState<HTMLVideoElement | null>(null);
  const [canvasFrame, setCanvasFrame] = useState<{ video: HTMLVideoElement; seconds: number }>();
  const heldFrame = canvasFrame && canvasFrame.video === canvasVideo ? canvasFrame.seconds : undefined;
  useEffect(() => { setCanvasFrame((frame) => frame?.video === canvasVideo ? frame : undefined); }, [canvasVideo]);
  useEffect(() => setUnavailableCanvas(undefined), [track?.id, canvasEnabled]);
  useLayoutEffect(() => { onSidebarCover?.(displayedCanvas ? track?.cover : undefined); }, [displayedCanvas, track?.cover, onSidebarCover]);
  const background = settings.lyrics_background;
  const artistUri = track?.artistUri;
  const albumUri = track?.albumUri;
  const year = track?.year ?? (albumYear?.uri === albumUri ? albumYear?.year : undefined);
  useEffect(() => {
    if (settings.lyrics_year_position === "off" || track?.year || !albumUri || !/^spotify:album:[A-Za-z0-9]{22}$/.test(albumUri)) return;
    let live = true;
    void host.releaseYear(albumUri)?.then((year) => {
      if (live && year) setAlbumYear({ uri: albumUri, year });
    });
    return () => { live = false; };
  }, [host, albumUri, track?.year, settings.lyrics_year_position]);
  function openTtml(trigger: HTMLButtonElement) {
    ttmlTrigger.current = trigger;
    setNotice("");
    setShowTtml(true);
  }

  function closeTtml() {
    setShowTtml(false);
    view.requestAnimationFrame(() => ttmlTrigger.current?.focus({ preventScroll: true }));
  }

  function searchAgain(action: Settings["lyrics_cache_action"]) {
    refreshLyrics(track ?? undefined, action);
  }

  function dismissPreview() {
    setShowingOriginal(false);
    if (reviewLyrics) {
      if (draftUri && savedPreview) dismissDraft(draftUri);
      onDismissReviewPreview?.();
    } else if (detachedPreview) setDismissedDetachedUri(draftUri);
    else if (draftUri) dismissDraft(draftUri);
  }

  function sleepTools() {
    window.clearTimeout(toolsTimer.current);
    if (lyricsPage.current) delete lyricsPage.current.dataset.tools;
  }

  function wakeTools() {
    if (!lyricsPage.current) return;
    lyricsPage.current.dataset.tools = "awake";
    window.clearTimeout(toolsTimer.current);
    toolsTimer.current = window.setTimeout(() => {
      if (lyricsPage.current?.querySelector(
        ".lyrics-fullscreen-controls :is(button, .lyrics-glass-seek, .lyrics-volume-pill):hover, .lyrics-toolbar:is(:hover, [data-effect-picker])",
      )) return;
      sleepTools();
    }, 750);
  }

  useEffect(() => {
    if (!showCreator) wakeTools();
    return () => window.clearTimeout(toolsTimer.current);
  }, [showCreator, immersive]);
  useEffect(() => {
    if (!notice || showSettings) return;
    const id = window.setTimeout(() => setNotice(""), 3_000);
    return () => window.clearTimeout(id);
  }, [notice, showSettings]);
  function showSubmission(feedback: SubmissionFeedback, closeEditor = false) {
    if (closeEditor && !feedback.error) closeCreator?.();
    showSubmissionNotice(feedback);
  }
  useEffect(() => {
    if (background !== "artist" || !artistUri || !trackId) return;
    let current = true;
    void host.artistHeader(artistUri, trackId)?.then((url) => {
      if (current && url) setArtistHeader({ uri: artistUri, url });
    });
    return () => { current = false; };
  }, [host, background, artistUri, trackId]);

  function change(patch: Partial<Settings>) {
    saveSettings({ ...readSettings(), ...patch });
  }

  async function exitDisplayFullscreen() {
    if (!parent.matches(":fullscreen")) return;
    exitingDisplay.current = true;
    try {
      await view.document.exitFullscreen();
    } catch (error) {
      exitingDisplay.current = false;
      throw error;
    }
  }

  function leaveFullscreen() {
    if (leaving) return;
    const finish = async () => {
      try {
        await exitDisplayFullscreen();
        setFullscreenMode(undefined);
      } catch {
        // Stay in fullscreen if Spotify rejects the exit.
      } finally {
        setLeaving(false);
      }
    };
    if (settings.fullscreen_animate_close && !settings.reduce_motion) {
      setLeaving(true);
      timer.current = view.setTimeout(finish, 180);
    } else void finish();
  }

  function toggleFullscreen(mode: FullscreenMode) {
    if (externalCinema) {
      if (parent.matches(":fullscreen")) void view.document.exitFullscreen().catch(() => {});
      else requestDisplayFullscreen(parent);
      return;
    }
    if (leaving) return;
    if (mode === "display" ? displayFullscreen : cinemaFullscreen) {
      leaveFullscreen();
      return;
    }
    resumeAfterReopen.current = false;
    onEnterImmersive?.();
    setFullscreenMode(mode);
    if (mode === "display") requestDisplayFullscreen(parent);
    else void exitDisplayFullscreen().catch(() => {});
  }

  useLayoutEffect(() => {
    if (!fullscreenRequest) return;
    window.clearTimeout(timer.current);
    resumeAfterReopen.current = true;
    setLeaving(false);
    setFullscreenMode(fullscreenRequest.mode);
  }, [fullscreenRequest]);
  useLayoutEffect(() => {
    const page = parent.ownerDocument;
    let wasFullscreen = parent.matches(":fullscreen");
    const noteWindowHidden = () => {
      if (page.hidden) resumeAfterReopen.current = true;
    };
    const sync = () => {
      const active = parent.matches(":fullscreen");
      setDisplayFullscreen(active);
      if (externalCinema) return;
      if (active) resumeAfterReopen.current = page.hidden;
      if (wasFullscreen && !active) {
        const exitedByView = exitingDisplay.current;
        exitingDisplay.current = false;
        const preferences = readSettings();
        // A native exit can arrive before Spotify reports that its window was hidden.
        if (!exitedByView && !preferences.fullscreen_remember_state) {
          view.clearTimeout(timer.current);
          setLeaving(false);
          setFullscreenMode(undefined);
          if (preferences.lyrics_escape_exits) close();
        }
      }
      wasFullscreen = active;
    };
    page.addEventListener("fullscreenchange", sync);
    if (!externalCinema) page.addEventListener("visibilitychange", noteWindowHidden);
    sync();
    return () => {
      page.removeEventListener("fullscreenchange", sync);
      page.removeEventListener("visibilitychange", noteWindowHidden);
    };
  }, [parent, close, externalCinema, view]);
  useEffect(() => {
    if (!resumeDisplay) return;
    const page = parent.ownerDocument;
    let active = true;
    let automaticFullscreen = false;
    const resume = () => {
      const hasActivation = page.hasFocus() && view.navigator.userActivation?.isActive;
      if (resumeAfterReopen.current && !page.hidden && (automaticFullscreen || hasActivation)) {
        requestDisplayFullscreen(parent);
      }
    };
    const automaticFullscreenPermission = { name: "fullscreen" as PermissionName, allowWithoutGesture: true };
    void view.navigator.permissions?.query(automaticFullscreenPermission)
      .then((permission) => {
        if (!active || permission.state !== "granted") return;
        automaticFullscreen = true;
        resume();
      }).catch(() => {});
    page.addEventListener("visibilitychange", resume);
    view.addEventListener("focus", resume);
    return () => {
      active = false;
      page.removeEventListener("visibilitychange", resume);
      view.removeEventListener("focus", resume);
    };
  }, [parent, resumeDisplay, view]);
  useEffect(() => () => view.clearTimeout(timer.current), [view]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 650));
    observer.observe(parent);
    return () => observer.disconnect();
  }, [parent]);
  useLayoutEffect(() => {
    parent.classList.toggle("immersive", immersive);
    parent.classList.toggle("lyssna-slide-away", leaving);
  }, [parent, immersive, leaving]);
  useLayoutEffect(() => {
    if (externalCinema || !fullscreen) return;
    const page = parent.ownerDocument;
    let buttonsVisible = true;
    const setVisible = (visible: boolean) => {
      buttonsVisible = visible;
      if (visible) parent.removeAttribute("data-window-buttons-hidden");
      void host.setWindowButtonsVisible(visible)
        ?.then(() => {
          if (!visible && !buttonsVisible) parent.setAttribute("data-window-buttons-hidden", "");
        })
        .catch((error) => {
          if (!visible) parent.removeAttribute("data-window-buttons-hidden");
          console.warn("[Lyssna Lyrics] Could not update Spotify window buttons", error);
        });
    };
    const hide = () => { if (!page.hidden) setVisible(false); };
    const show = () => setVisible(true);
    hide();
    view.addEventListener("focus", hide);
    view.addEventListener("pageshow", hide);
    view.addEventListener("pagehide", show);
    page.addEventListener("visibilitychange", hide);
    page.addEventListener("fullscreenchange", hide);
    return () => {
      view.removeEventListener("focus", hide);
      view.removeEventListener("pageshow", hide);
      view.removeEventListener("pagehide", show);
      page.removeEventListener("visibilitychange", hide);
      page.removeEventListener("fullscreenchange", hide);
      show();
    };
  }, [externalCinema, fullscreen, host, parent, view]);
  useLayoutEffect(() => {
    onFullscreenChange?.(fullscreenMode, preferences.fullscreen_remember_state);
  }, [fullscreenMode, onFullscreenChange, preferences.fullscreen_remember_state]);
  useEffect(() => {
    if (externalCinema) return;
    const update = () => setWindowPosition(window.screenX, window.screenY);
    update();
    if (!settings.space_gravity || settings.reduce_motion) return;
    const id = window.setInterval(update, 100);
    return () => clearInterval(id);
  }, [externalCinema, settings.space_gravity, settings.reduce_motion]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (showCreator && !showSettings) return;
      const shortcut = settings.fullscreen_f_shortcut && isFullscreenShortcut(event);
      if (shortcut && (showSettings || showTtml || shownQuickPicker)) return;
      if (!shortcut && event.key !== "Escape" && event.key !== "F11") return;
      if (event.key === "Escape" && event.composedPath().some(node =>
        (node as Element).matches?.('[role="combobox"][aria-expanded="true"]'))) return;
      if (parent.querySelector(".lyssna-song-sheet:is(:popover-open, :modal), .lyssna-build-channels:popover-open") ||
        (event.key === "Escape" && parent.querySelector(".lyssna-review-quote-menu:popover-open"))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (shownQuickPicker && event.key === "Escape") closeQuickPicker();
      else if (showTtml) closeTtml();
      else if (showSettings) closeSettings();
      else if (shortcut || event.key === "F11") {
        if (!externalCinema && fullscreen && !resumeDisplay && !event.shiftKey) leaveFullscreen();
        else toggleFullscreen(event.shiftKey ? "cinema" : "display");
      }
      else if (fullscreen && !settings.lyrics_escape_exits) {
        if (externalCinema) toggleFullscreen("display");
        else leaveFullscreen();
      }
      else close();
    };
    view.document.addEventListener("keydown", keyboard);
    return () => view.document.removeEventListener("keydown", keyboard);
  });

  function resumeFullscreenOnClick(event: MouseEvent<HTMLElement>) {
    if (!resumeDisplay || !resumeAfterReopen.current || leaving || showSettings || showTtml || shownQuickPicker ||
      !event.isTrusted || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("a, button:not(.lyric-line), input, textarea, select, .lyrics-toolbar, .lyrics-fullscreen-controls")) return;
    // Clicking the restored lyrics gives Spotify the activation required for display fullscreen.
    requestDisplayFullscreen(parent);
  }

  const canvasBackdrop = displayedCanvas && !narrating &&
    (background === "animated" || (instrumental && background === "static"));
  const hasAmbience = artwork && (background === "animated" || background === "static");
  const banner = background === "artist" && artistHeader?.uri === artistUri ? artistHeader?.url : undefined;
  const backgroundImage = background === "cover" || background === "artist" ? banner || artwork : undefined;
  const compact = !coverOnly && (narrow || settings.lyrics_compact);
  const className = `lyrics-page ${narrating ? "dj-narration" : ""} ${canvas ? "canvas-lyrics" : ""} ${instrumentalCanvas ? "instrumental-canvas" : ""} ${compact ? "narrow" : ""}
    ${hideArtwork ? "no-artwork" : ""} ${settings.lyrics_artwork_right && !coverOnly ? "artwork-right" : ""} ${coverOnly ? "no-lyrics" : ""}
    ${background === "color" ? "colour-background" : ""} ${settings.lyrics_toolbar_bottom ? "toolbar-bottom" : ""}
    ${settings.reduce_motion ? "reduce-motion" : ""} ${settings.glass_seek ? "" : "flat-seek"}`;
  const pageStyle = { ...fonts, ...lyricSizeStyles,
    "--lyrics-cover-color": coverColour, "--hero": coverColour } as CSSProperties;
  const artworkDock = immersive && !!track?.cover && !displayedCanvas && !compact && !hideArtwork && !narrating;
  const toolbarOnCover = coverOnly && artworkDock;
  const details = track && <TrackMetadata host={host} track={track} year={year} yearPosition={settings.lyrics_year_position}
    reduceMotion={settings.reduce_motion} orderByWidth={!!canvas} />;
  const instrumentalNote = <p className="lyrics-instrumental-note rainbow-text">🎵 This track is instrumental, enjoy the vibes!</p>;
  const toolbar = <div className={`lyrics-toolbar${settings.liquid_glass ? " liquid-glass" : ""}`} ref={quickToolbar} data-effect-picker={shownQuickPicker?.id}
    data-vertical={compact && !narrow || undefined} role="toolbar" aria-label="View controls">
    <div className="lyrics-toolbar-actions">
      {([
        ["experimental_word_sync", "Experimental word sync", WordSyncIcon],
        ["lyrics_compact", "Compact lyrics", CompactIcon],
        ["lyrics_hide_artwork", "Hide artwork", HideArtworkIcon],
        ["lyrics_artwork_right", "Artwork on the right", SwapSidesIcon],
      ] as const).map(([key, label, Icon]) => <button type="button" key={key} data-icon={key} title={label}
        className={`icon-button${settings[key] ? " active" : ""}`} aria-label={label} aria-pressed={settings[key]}
        onClick={() => {
          if (key === "lyrics_artwork_right") prepareArtworkSwap();
          change({ [key]: !settings[key] });
        }}><Icon /></button>)}
      {quickEffects.filter(({ id }) => settings.pinned_lyric_effects.includes(id)).map((effect) => {
        const { id, label, Icon } = effect;
        if (effect.kind === "picker") return <Fragment key={id}>
          <button className="icon-button" type="button" data-icon={id}
            title={label} aria-label={label} aria-expanded={shownQuickPicker?.id === id}
            onClick={(event) => {
              quickPickerTrigger.current = event.currentTarget;
              if (shownQuickPicker === effect) closeQuickPicker();
              else setQuickPicker(effect);
            }}><Icon /></button>
          {shownQuickPicker === effect && <div className="lyssna-quick-expansion">
            <QuickEffectPicker effect={effect} settings={preferences} change={change} close={closeQuickPicker}
              view={view} vertical={compact && !narrow} />
          </div>}
        </Fragment>;
        const active = settings[effect.id];
        return <button type="button" key={id} data-icon={id} title={label} aria-label={label} aria-pressed={active}
          className={`icon-button${active ? " active" : ""}`}
          onClick={() => change({ [id]: !active })}><Icon /></button>;
      })}
      <span className="toolbar-divider" aria-hidden="true" />
      <button type="button" className="icon-button" data-icon="lyrics-source" title="Lyrics source for this song"
        aria-label="Lyrics source for this song" aria-expanded={showSourcePicker} aria-controls={showSourcePicker ? sourcePickerId : undefined}
        disabled={!track} onClick={(event) => {
          if (!track) return;
          quickPickerTrigger.current = event.currentTarget;
          if (showSourcePicker) closeQuickPicker();
          else setQuickPicker({ id: "lyrics-source", trackId: track.id });
        }}><ListMusic size={18} aria-hidden="true" /></button>
      {showSourcePicker && track && <SongSourcePicker id={sourcePickerId} track={track} trigger={quickPickerTrigger} view={view}
        close={closeQuickPicker} onApplied={preview ? dismissPreview : undefined}
        onError={() => host.notifyError("Couldn’t save this song’s lyrics source.")} />}
      <button type="button" className="icon-button" data-icon="upload" title="Load TTML" aria-label="Load TTML"
        aria-haspopup="dialog" onClick={(event) => openTtml(event.currentTarget)}><UploadIcon /></button>
      {settings.lyrics_cache_button && <button type="button" className="icon-button" data-icon="retry" title="Refresh lyrics" aria-label="Refresh lyrics"
        aria-busy={waiting} disabled={!track || waiting}
        onClick={() => searchAgain(settings.lyrics_cache_action)}><RetryIcon /></button>}
      <button type="button" className="icon-button" data-icon="settings" title="Lyssna settings" aria-label="Lyssna settings"
        onClick={() => { setNotice(""); setSettingsPage("settings"); }}><GearIcon size={18} /></button>
      {!externalCinema && <button type="button" className={`icon-button${cinemaFullscreen ? " active" : ""}`}
        data-icon="cinema" title={cinemaFullscreen ? "Exit Cinema mode" : "Cinema mode"} aria-label="Cinema mode" aria-pressed={cinemaFullscreen}
        onClick={() => toggleFullscreen("cinema")}><CinemaModeIcon /></button>}
      <button type="button" className="icon-button" data-icon="fullscreen" title={displayFullscreen ? "Exit full screen" : "Full screen"}
        aria-label={displayFullscreen ? "Exit full screen" : "Full screen"}
        data-fullscreen-active={displayFullscreen || undefined} onClick={(event) => toggleFullscreen(event.shiftKey ? "cinema" : "display")}><FullScreenIcon active={displayFullscreen} /></button>
    </div>
  </div>;
  const renderCover = (controls?: ReactNode) => <div className="lyrics-media lyrics-motion-stage">
    <TrackArtwork className={`cover${settings.cover_animation && !settings.reduce_motion ? " crossfade" : ""}`}
      key={trackCover || trackId} src={cover} placeholder={placeholder}
      onUnavailable={() => { if (trackId && trackCover) setFailedCover({ trackId, url: trackCover }); }} />
    {(appleCover || motion.state === "loading") && <MotionArtwork cover={motion} playing={playing} />}
    {controls}
    {toolbarOnCover && toolbar}
  </div>;
  const playback = immersive && (track || narrating) && <FullscreenControls host={host} capture={capture} playing={playing} settings={settings}
    view={view} trackId={trackId} narrating={narrating} localPlayback={localPlayback} coverOnly={coverOnly}
    renderCover={artworkDock ? renderCover : undefined} details={artworkDock ? details : undefined} />;
  function prepareArtworkSwap() {
    const page = lyricsPage.current;
    if (!page || compact || hideArtwork || coverOnly || settings.reduce_motion || view.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const artwork = canvas ? ".lyrics-canvas-cover, .lyrics-details" : ".lyrics-album";
    const lyricsColumn = page.querySelector(".gravity-stage") ? ".gravity-credits" : ".lyrics-body";
    const elements = page.querySelectorAll<HTMLElement>(`${artwork}, ${lyricsColumn}, :scope > .lyrics-fullscreen-controls`);
    swapStart.current = new Map(Array.from(elements, (element) => [element, element.getBoundingClientRect()]));
  }
  const settingsPanelProps = {
    host, settings: preferences, change, options, view, track: track ?? undefined, developerMode: host.developerMode,
    removeRecording: capture.recordings.remove,
  };
  return <>
    {!showCreator && (canvasBackdrop
      ? <CanvasBackdrop video={canvasVideo} cover={artwork} brightness={settings.lyrics_background_brightness}
        animate={background === "animated" && !settings.reduce_motion} />
      : hasAmbience && <Ambience image={artwork} animate={playing && background === "animated"} reduceMotion={settings.reduce_motion}
        brightness={settings.lyrics_background_brightness}
        followMotion={background === "animated" && appleCover && motion.state === "ready"} />)}
    {!showCreator && backgroundImage && <img className="lyrics-background" src={backgroundImage}
      style={{ "--artwork-blur": `${settings.lyrics_background_blur}px` } as CSSProperties}
      onError={banner ? () => setArtistHeader((current) => current?.url === banner && current.uri === artistUri ? undefined : current) : undefined} alt="" />}
    {reviewEditor && (showCreator || keepCreator) && <div className="lyssna-creator-container" ref={creatorPage} style={pageStyle} data-draft-preview={keepCreator || undefined}>
      <CreatorSurface host={host} view={view} settings={preferences} close={closeCreator ?? close}
        renderSettings={(creatorSections, close, controlsAction) => <SettingsPanel {...settingsPanelProps}
          creatorSections={creatorSections} controlsAction={controlsAction} close={close} />}
        reviewEditor={reviewEditor} previewing={keepCreator}
        capture={capture} confirmFirstUpload={confirmFirstUpload}
        onSubmitted={showSubmission}
        onLocalPlayback={setCreatorPlayback} manageStoredData={(trigger) => {
        settingsTrigger.current = trigger ?? undefined;
        setNotice("");
        setSettingsPage("storage");
      }} />
    </div>}
    {!showCreator && <section ref={lyricsPage} className={className} aria-label="Lyssna Lyrics" style={pageStyle}
      data-frost={winter && settings.lyrics_snow_frost || undefined}
      data-icy-glow={winter && settings.lyrics_snow_glow || undefined}
      data-ambient-canvas={canvasBackdrop && background === "animated" ? "" : undefined}
      data-rainbow-lyrics={rainbowMode(settings.lyrics_rainbow, settings.reduce_motion)}
      data-always-show={immersive && settings.fullscreen_always_show !== "none" ? settings.fullscreen_always_show : undefined}
      onClickCapture={resumeFullscreenOnClick}
      onPointerMove={wakeTools} onPointerLeave={sleepTools} onKeyDownCapture={wakeTools}>
      {narrating && <DJInterlude playing={playing} reduceMotion={settings.reduce_motion} />}
      {!narrating && (track ? <>
        <div className="lyrics-album">
          {artworkDock ? playback : <>
            {displayedCanvas ? <CanvasArtwork key={`${track.id}:${spotifyCanvas?.fileId ?? displayedCanvas.url}`}
              info={displayedCanvas} cover={artwork ?? ""} playing={playing && !settings.reduce_motion}
              onUnavailable={canvasUnavailable} onVideo={setCanvasVideo} heldFrame={heldFrame} /> : renderCover()}
            {instrumentalCanvas ? <div className="lyrics-instrumental-details">{details}{instrumentalNote}</div> : details}
          </>}
        </div>
        {!coverOnly && <div className="lyrics-body">
          {missing ? settings.lyrics_no_lyrics_notice && <MissingLyrics key={track.id} track={track} host={host}
            searchAgain={() => searchAgain("song")} openTtml={openTtml}
            openCreator={openCreator && (() => {
              if (!preferences.ttml_creator) change({ ttml_creator: true });
              openCreator();
            })} />
            : <TrackLyrics key={track.id} track={track} host={host} playing={playing} settings={settings} view={view}
              duration={duration} lyrics={lyrics} waiting={waiting} localPlayback={localPlayback}
              visualiser={showVisualiser ? visualiser : undefined} onReviewQuote={onReviewQuote}
              sourceSwitch={preview ? undefined : foundLyrics.sourceSwitch} submittedLyrics={displayedPreview && submittedLyrics} />}
        </div>}
        {showDraftBanner && <div ref={draftBanner} className="ttml-draft-banner">
          <button type="button" className="ttml-draft-close" aria-label="Close lyrics preview" title="Close preview" onClick={dismissPreview}>
            <X size={15} aria-hidden="true" />
          </button>
          <span role="status">{review?.historical ? `Displaying: Version ${review.historical.version}` :
            showingOriginal ? submittedLyrics ? "Showing submitted lyrics" : "Showing original lyrics"
            : submittedLyrics ? "Showing the review preview" : "Showing your TTML draft"}</span>
          {!review?.historical && (review || preferences.ttml_creator) && openCreator && <button type="button" onClick={() => {
            if (fullscreen && !externalCinema) leaveFullscreen();
            openCreator();
          }}>{review && !currentReviewDraft ? "Open in Creator" : "Back to Creator"}</button>}
          {!review?.exact && <button type="button" aria-pressed={showingOriginal} onClick={() => setShowingOriginal(value => !value)}>
            {submittedLyrics ? "Submitted Lyrics" : "Original lyrics"}
          </button>}
          <button type="button" aria-pressed={draftReviewer} onClick={() => setReviewerOverride(!draftReviewer)}>Reviewer mode</button>
        </div>}
      </> : <div className="lyrics-message"><Music2 /><h2>Play something you love</h2><p>Your lyrics will appear here.</p></div>)}
      {track && showVisualiser && <SpotifyVisualiser key={track.id} host={host} trackId={track.id}
        opacity={settings.lyrics_visualiser_opacity} lyrics={lyrics} playing={playing} capture={capture} motion={visualiser} read={localPlayback?.read} />}
      {track && !narrating && (settings.lyrics_snowfall || settings.lyrics_new_year_countdown || settings.lyrics_new_year_fireworks) &&
        <SeasonalEffects snowfall={winter} settings={settings}
          everyMidnight={settings.lyrics_new_year_every_midnight}
          fireworkVolume={settings.lyrics_new_year_firework_volume}
          countdown={settings.lyrics_new_year_countdown} fireworks={settings.lyrics_new_year_fireworks} view={view} reduceMotion={settings.reduce_motion}
          host={host} trackId={track.id} playing={playing} capture={capture} lyrics={lyrics} read={localPlayback?.read} />}
      {!toolbarOnCover && toolbar}
      {resumeDisplay && !leaving && !showSettings && !showTtml && !shownQuickPicker &&
        <button type="button" className="lyrics-resume-fullscreen" onClick={() => requestDisplayFullscreen(parent,
          () => host.notifyError("Spotify couldn't enter full screen."))}><FullScreenIcon />Resume full screen</button>}
      {!showSettings && notice && <FeedbackNotice className="lyssna-popout-error" tone="success">{notice}</FeedbackNotice>}
      {!artworkDock && playback}
      {!narrating && track && instrumental && !instrumentalCanvas && instrumentalNote}
    </section>}
    {!showCreator && showTtml && <LoadTtml song={track ? track.title || "Unknown song" : undefined} track={track ?? undefined}
      localRecording={track?.local ? { track, duration, host, isrc: localIsrc } : undefined}
      glass={settings.liquid_glass} style={fonts}
      reviewer={preferences.ttml_reviewer} onReviewer={(ttml_reviewer) => change({ ttml_reviewer })}
      onSubmit={async (file) => {
        if (!track) throw new Error("Play the song you want to submit lyrics for.");
        const target = track.local ? { ...track, isrc: localIsrc } : track;
        const result = await submitLyssnaTtml(file, target, host, confirmFirstUpload);
        if (!result) return;
        if (result.approved) refreshPublishedLyrics(target, result.isrc, result.published);
        dismissDraft(spotifySongUri(track.id), true);
        closeTtml();
        showSubmission(result);
      }}
      onLoad={async (file, mode) => {
        if (!track) throw new Error("Play a song first.");
        await importLyricFile(file, track, mode, () => host.track()?.id);
        closeTtml();
        setNotice("Imported lyrics.");
      }}
      onReset={async () => {
        if (!track) return;
        await removeLocalLyrics(spotifySongUri(track.id), true);
        closeTtml();
        setNotice("Imported lyrics cleared for this song.");
      }}
      onGuide={() => view.open("https://lyssna.org/guides", "_blank", "noopener,noreferrer")}
      listSaved={listLocalLyrics} deleteSaved={removeLocalLyrics} onPlay={host.playTrack} onDownload={downloadTtml}
      onBulk={(files, signal) => loadBulkLyrics(files, host, signal)} searchSongs={host.searchTracks}
      attachSong={attachBulkLyrics} onClose={closeTtml} />}
    {settingsPage && <SettingsPanel key={settingsPage} {...settingsPanelProps} close={closeSettings}
      initialSubmenu={settingsPage === "storage" ? "storage" : undefined}
      canvasFrame={{ video: canvasVideo, heldFrame,
        hold: (seconds) => { if (canvasVideo) setCanvasFrame({ video: canvasVideo, seconds }); },
        release: () => setCanvasFrame(undefined) }} />}
    {firstUploadNotice}
    {submission && <SubmissionNotice key={submission.id} feedback={submission.feedback} style={fonts}
      reduceMotion={preferences.reduce_motion}
      container={parent.matches(":fullscreen") ? parent : view.document.body} />}
  </>;
}

function ProfileSettings({ host, options, close, capture, request }: {
  host: Host; options: BuildOptions; close(): void; capture: SpotifyCapture; request: SettingsRequest;
}) {
  const settings = useLiveSettings();
  const { track } = usePlayback(host);
  return <SettingsPanel host={host} settings={settings} change={(patch) => saveSettings({ ...readSettings(), ...patch })}
    removeRecording={capture.recordings.remove}
    initialSubmenu={request.page === "storage" ? "storage" : undefined}
    close={close} options={options} track={track ?? undefined} developerMode={host.developerMode} />;
}

export default function start(options: BuildOptions) {
  const host = getHost();
  const stopMarketplaceDeferral = deferMarketplaceCatalog(host);
  const reset = takeSettingsReset();
  if (!reset) {
    try {
      const plugin = startWithConsent(host, options);
      return { open: plugin.open, dispose() { stopMarketplaceDeferral(); plugin.dispose(); } };
    } catch (error) {
      stopMarketplaceDeferral();
      throw error;
    }
  }

  // Run after reload so creator drafts and captures finish closing before their storage is cleared.
  let plugin: ReturnType<typeof startWithConsent> | undefined;
  let disposed = false;
  let openRequested = false;
  void applySettingsReset(reset).catch((error) => {
    console.warn("[Lyssna Lyrics] Reset failed:", error);
    if (!disposed) host.notifyError("Could not complete the Lyssna reset. Try again in Settings > Advanced.");
  }).then(() => {
    if (disposed) return;
    plugin = startWithConsent(host, options);
    if (openRequested) plugin.open();
  });
  return {
    open() { if (plugin) plugin.open(); else openRequested = true; },
    dispose() { disposed = true; stopMarketplaceDeferral(); plugin?.dispose(); },
  };
}

function startWithConsent(host: Host, options: BuildOptions) {
  if (acceptedTerms()) return startPlugin(host, options);
  let plugin: ReturnType<typeof startPlugin> | undefined;
  const consent = startTermsConsent(host, readSettings().liquid_glass, () => {
    plugin = startPlugin(host, options);
  });
  return {
    open() { (plugin ?? consent).open(); },
    dispose() { consent.dispose(); plugin?.dispose(); },
  };
}

function startPlugin(host: Host, options: BuildOptions) {
  initializeSettingsBadges(options.hiddenVersion ?? options.channels[options.channel]);
  const capture = createSpotifyCapture(host);
  const notifications = startLyssnaNotifications();
  const stopSubmissionPlaylist = startSubmissionPlaylist(host, notifications);
  importPluginPreferences();
  const stylesheet = document.createElement("style");
  stylesheet.textContent = `${fontCss}\n${desktopCss}\n${settingsCss}\n${ttmlCss}\n${meterCss}\n${viewCss}\n${scrollbars}\n${windowDragCss}\n${dropdownCss}`;
  document.head.append(stylesheet);
  const syncPausedSeekbar = () => document.documentElement.classList.toggle("lyssna-playback-paused", host.paused());
  const stopPausedSeekbar = host.watchControls(syncPausedSeekbar);
  syncPausedSeekbar();
  const wrapped = startWrapped(host, (uri, preloadedLyrics) =>
    <WrappedCaptions host={host} uri={uri} preloadedLyrics={preloadedLyrics} />, () => close?.());
  let button: ReturnType<Host["button"]> | undefined;
  let playbarButtons: ReturnType<typeof playbarViewButtons> | undefined;
  let reviewButton: ReturnType<typeof reviewTopbar> | undefined;
  let whatsNewButton: ReturnType<typeof whatsNewTopbar> | undefined;
  let pendingButton: ReturnType<typeof pendingTopbar> | undefined;
  const sidebarButton = (kind: SidebarKind) => kind === "review" ? reviewButton : kind === "pending" ? pendingButton : whatsNewButton;
  let showPlaybarPopout = false;
  let showPlaybarCinema = false;
  let showSpotifyMotion = false;
  let immersiveLyrics = false;
  let syncSpotifyMotion: ((panel?: HTMLElement | null) => void) | undefined;
  let creatorEnabled = false;
  let creatorOpen = false;
  let close: ((forget?: boolean) => void) | undefined;
  let mainContainer: HTMLElement | undefined;
  const reviewEditor = createReviewEditor();
  let reviewPreview: ReviewPreview | undefined;
  const panels: Partial<Record<SidebarKind, { container: HTMLElement; shadow: ShadowRoot; root: Root; panelId: string }>> = {};
  let sidebar: {
    kind: SidebarKind;
    notificationSubmission?: ReviewSubmission;
    native: ReturnType<typeof watchNativeSidebar>;
    placement: ReturnType<typeof placeReviewSidebar>;
    resize: ReturnType<typeof resizeReviewSidebar>;
  } | undefined;
  let openingSubmission = false;
  let feedbackSeek: AbortController | undefined;
  let disposed = false;
  let autoRecord = false;
  let promptAutoRecord = false;
  let recorder: { root: Root; container: HTMLElement } | undefined;
  let creatorWindowPlayback: CreatorPlayback | undefined;
  let recorderPlayback: CreatorPlayback | undefined;
  let renderMainView: (() => void) | undefined;
  function syncRecorder() {
    if (disposed || !autoRecord) {
      recorder?.root.unmount();
      recorder?.container.remove();
      recorder = undefined;
      return;
    }
    if (!recorder) {
      const container = document.createElement("div");
      container.className = "lyssna-auto-record-host";
      document.body.append(container);
      recorder = { root: host.mount(container), container };
    }
    recorder.root.render(<PlaybarRecorder host={host} capture={capture} editorOpen={creatorOpen} prompt={promptAutoRecord}
      playback={recorderPlayback} manageStoredData={openStoredData} />);
  }
  function setRecordingPlayback(playback?: CreatorPlayback) {
    creatorWindowPlayback = playback;
    const recordedPlayback = playback?.returnToSpotify ? playback : undefined;
    if (!disposed && recorderPlayback !== recordedPlayback) {
      recorderPlayback = recordedPlayback;
      syncRecorder();
    }
    detached?.renderPreview();
  }
  function syncPlaybar() {
    if (!playbarButtons) return;
    const controls = findPlaybarControls();
    button?.sync?.(controls);
    playbarButtons.sync(controls, showPlaybarPopout, showPlaybarCinema && host.developerMode !== false, creatorEnabled || creatorOpen, creatorOpen);
  }
  function setCreator(open: boolean, previewDraft = true) {
    if (creatorOpen === open) return;
    capture.setRecordingMode(open, autoRecord);
    if (!open) {
      reviewEditor.cancel();
      const track = host.track();
      if (previewDraft && track) publishDraftPreview(spotifySongUri(track.id));
    }
    creatorOpen = open;
    button?.setActive(!!close && !open);
    renderMainView?.();
    syncPlaybar();
    syncRecorder();
    detached?.renderPreview();
  }
  type DetachedMode = "popout" | "cinema";
  let detached: { mode: DetachedMode; view: Window; dismiss(): void; renderPreview(): void } | undefined;
  let stopPlaylistRecordings: (() => void) | undefined;
  let connection: ReturnType<typeof connectionTopbar> | undefined;
  function applyRuntimeSettings() {
    const settings = readSettings();
    if (settings.connection_status) connection ??= connectionTopbar(host, options);
    else {
      connection?.dispose();
      connection = undefined;
    }
    if (settings.playlist_recording_progress) stopPlaylistRecordings ??= startPlaylistRecordings(host);
    else {
      stopPlaylistRecordings?.();
      stopPlaylistRecordings = undefined;
    }
    const diagnosticsByDefault = !options.hiddenVersion && (options.channel === "beta" || options.channel === "canary");
    setDiagnosticLogging(typeof settings.diagnostic_logging === "boolean" ? settings.diagnostic_logging : diagnosticsByDefault);
    document.documentElement.toggleAttribute(popupGlassAttribute, !!settings.liquid_glass);
    detached?.view.document.documentElement.toggleAttribute(popupGlassAttribute, !!settings.liquid_glass);
    autoRecord = settings.ttml_creator && settings.auto_record;
    promptAutoRecord = settings.auto_record_prompt;
    capture.setRecordingMode(creatorOpen, autoRecord);
    showPlaybarPopout = settings.cinema_lyrics;
    showPlaybarCinema = settings.cinema_window;
    const stopCreator = creatorEnabled && !settings.ttml_creator && !sidebar;
    creatorEnabled = settings.ttml_creator;
    const motion = settings.apple_animated_artwork !== "off" && !settings.reduce_motion;
    if (motion !== showSpotifyMotion) {
      showSpotifyMotion = motion;
      syncSpotifyMotion?.();
    }
    if (stopCreator) setCreator(false);
    syncPlaybar();
    syncRecorder();
    setFrameCap(settings.animation_fps_cap_enabled ? settings.animation_fps_cap : 0);
  }
  applyRuntimeSettings();
  void clearLegacySpectrogramsOnUpgrade().catch(() => logDiagnostic("creator", "legacy-spectrogram-cleanup-failed"));
  window.addEventListener(settingsEvent, applyRuntimeSettings);
  function disposeRuntimeSettings() {
    stopPlaylistRecordings?.();
    window.removeEventListener(settingsEvent, applyRuntimeSettings);
    document.documentElement.removeAttribute(popupGlassAttribute);
    recorder?.root.unmount();
    recorder?.container.remove();
    recorder = undefined;
    void capture.stop();
  }
  let enterFullscreen: ((mode: FullscreenMode) => void) | undefined;
  let showMainSettings: ((request: SettingsRequest) => void) | undefined;
  let closeProfileSettings: (() => void) | undefined;
  let card: { panel: HTMLElement; container: HTMLElement; dispose(): void } | undefined;
  let mutedPreviewPanel: HTMLElement | undefined;
  let backdrop: { panel: HTMLElement; container: HTMLElement; dispose(): void } | undefined;
  let sidebarCover: string | undefined;
  let opening = false;
  let switchingLyricsView = false;
  let rememberedView = readViewSession();
  let pendingView = rememberedView;
  let restoringRoute = false;
  let restoredFullscreenRoute: string | undefined;
  let unloading = false;
  const sidebarArtwork = nowPlayingArtwork(host.playing);

  function openProfileSettings() {
    openSettings({ page: "settings" });
  }
  function openStoredData(trigger: HTMLElement | null) {
    openSettings({ page: "storage", trigger });
  }
  function openSettings(request: SettingsRequest) {
    if (disposed || closeProfileSettings) return;
    if (showMainSettings) {
      showMainSettings(request);
      return;
    }
    const parent = document.createElement("div");
    parent.className = "lyssna-lyrics-view lyssna-profile-settings";
    document.body.append(parent);
    const root = host.mount(parent);
    const dismiss = () => {
      closeProfileSettings = undefined;
      root.unmount();
      parent.remove();
      request.trigger?.focus({ preventScroll: true });
    };
    closeProfileSettings = dismiss;
    root.render(<ProfileSettings host={host} options={options} close={dismiss} capture={capture} request={request} />);
  }

  function rememberView(lyrics: boolean, mode?: FullscreenMode) {
    const route = host.viewLocation() ?? rememberedView?.route;
    const fullscreenMode = lyrics ? mode : undefined;
    if (rememberedView && route === rememberedView.route && lyrics === rememberedView.lyrics &&
      fullscreenMode === rememberedView.fullscreenMode) return;
    rememberedView = { route, lyrics, fullscreenMode };
    saveViewSession(rememberedView);
  }

  function restoreView() {
    const saved = pendingView;
    const route = host.viewLocation();
    if (!saved || !route || !host.mainView()) return;
    pendingView = undefined;
    if (saved.route && route !== saved.route) {
      if (route !== "/") {
        rememberView(false);
        return;
      }
      restoringRoute = true;
      try {
        host.restoreView(saved.route);
      } catch (error) {
        console.warn("[Lyssna Lyrics] Could not restore the last Spotify page", error);
      } finally {
        restoringRoute = false;
      }
    }
    const fullscreenMode = readSettings().fullscreen_remember_state ? saved.fullscreenMode : undefined;
    restoredFullscreenRoute = fullscreenMode ? saved.route ?? route : undefined;
    if (saved.lyrics) void open(fullscreenMode);
    else rememberView(false);
  }

  function setSidebarCover(cover?: string) {
    if (sidebarCover === cover) return;
    sidebarCover = cover;
    sidebarArtwork.sync(findNowPlaying(), cover);
  }

  async function openDetached(mode: DetachedMode) {
    if (opening || disposed) return;
    const cinema = mode === "cinema";
    if (detached?.mode === mode) {
      if (cinema) detached.view.focus();
      else detached.dismiss();
      return;
    }
    if (cinema ? host.developerMode === false : !pictureInPicture) return;
    let previewingCreator = creatorOpen;
    opening = true;
    try {
      const view = cinema ? window.open("", "_blank", "popup=yes,width=1280,height=720")
        : await pictureInPicture?.requestWindow({ width: 900, height: 640, disallowReturnToOpener: true });
      if (!view) throw new Error("Spotify did not create the requested lyrics window.");
      if (disposed) { view.close(); return; }
      detached?.dismiss();
      try {
        view.document.head.append(stylesheet.cloneNode(true));
        view.document.documentElement.toggleAttribute(popupGlassAttribute, !!readSettings().liquid_glass);
        copySpotifyFonts(view.document);
        const parent = view.document.createElement("div");
        parent.className = cinema ? "lyssna-lyrics-view lyssna-cinema-window immersive" : "lyssna-lyrics-view lyssna-popout-view";
        if (cinema) view.document.title = "Cinema Lyrics · Lyssna";
        view.document.body.append(parent);
        const root = host.mount(parent);
        const release = () => {
          if (detached?.view !== view) return;
          view.removeEventListener("pagehide", release);
          window.removeEventListener("pagehide", dismiss);
          detached = undefined;
          playbarButtons?.setPopoutActive(false);
          playbarButtons?.setCinemaActive(false);
          root.unmount();
          syncNowPlaying();
        };
        const dismiss = () => { release(); view.close(); };
        view.addEventListener("pagehide", release, { once: true });
        window.addEventListener("pagehide", dismiss, { once: true });
        const returnToCreator = async () => {
          if (!creatorOpen) await open("creator");
          if (creatorOpen) {
            dismiss();
            window.focus();
          }
        };
        const renderDetached = () => {
          previewingCreator ||= creatorOpen;
          const preview = previewingCreator ? { playback: creatorWindowPlayback } : undefined;
          root.render(<SongSheetScope>{cinema
            ? <LyricsView host={host} options={options} close={dismiss} parent={parent} view={view} capture={capture}
              detachedPreview={preview} openCreator={() => void returnToCreator()} />
            : <PopoutView host={host} view={view} close={dismiss} preview={preview} />}</SongSheetScope>);
        };
        detached = { mode, view, dismiss, renderPreview: renderDetached };
        playbarButtons?.setPopoutActive(!cinema);
        playbarButtons?.setCinemaActive(cinema);
        if (cinema) {
          wrapped.suspend();
          if (!previewingCreator) close?.();
        }
        syncNowPlaying();
        renderDetached();
      } catch (error) {
        if (detached?.view === view) detached.dismiss();
        else view.close();
        throw error;
      }
    } finally {
      opening = false;
    }
  }

  function openCinemaWindow() {
    void openDetached("cinema").catch((error) => {
      console.warn("[Lyssna Lyrics] Could not open Cinema Lyrics", error);
      host.notifyError("Spotify couldn’t open the Cinema Lyrics window. Check that Spotify DevTools is enabled.");
    });
  }

  function syncSidebar(forcePlacement = false) {
    if (!sidebar) return;
    const { placement, native, resize } = sidebar;
    const { floating, sidebar: nativeSlot } = placement.sync(host.mainView(), forcePlacement);
    resize.place(floating);
    native.sync(nativeSlot);
  }

  const resizeSidebarLayout = () => syncSidebar(true);

  function detachSidebar() {
    if (!sidebar) return;
    const { kind, native, placement, resize } = sidebar;
    window.removeEventListener("resize", resizeSidebarLayout);
    native.dispose();
    placement.dispose();
    resize.dispose();
    resize.handle.remove();
    sidebar = undefined;
    panels[kind]?.container.remove();
  }

  function closeSidebar(restoreFocus = true, source: "panel" | "toolbar" | "native-panel" | "account" = "panel") {
    const kind = sidebar?.kind;
    if (!kind) return;
    if (diagnosticLoggingEnabled())
      logDiagnostic("review", "close", { kind, source, native: reviewPanelKind(host.rightSidebarPanel()), restoreFocus });
    detachSidebar();
    renderSidebar(kind);
    try { localStorage.removeItem(sidebarStorage[kind]); } catch { /* Storage may be unavailable. */ }
    const button = sidebarButton(kind);
    button?.sync(false);
    if (restoreFocus) button?.focus();
  }

  function disposeSidebarPanel(kind: SidebarKind) {
    if (sidebar?.kind === kind) detachSidebar();
    panels[kind]?.root.unmount();
    delete panels[kind];
  }

  function openSidebar(kind: SidebarKind, source: "toolbar" | "restore" | "feedback", notificationSubmission?: ReviewSubmission) {
    if (kind === "pending" && !lyssnaSessionIdentity()) return;
    if (disposed || sidebar?.kind === kind) return;
    closeSidebar(false, "toolbar");
    if (diagnosticLoggingEnabled()) logDiagnostic("review", "open", {
      kind, source, native: reviewPanelKind(host.rightSidebarPanel()), reused: !!panels[kind],
      sharedWidthAvailable: !!host.rightSidebarWidth,
    });
    closeDevicePicker();
    closeSpotifyRightSidebar(host.rightSidebarPanel);
    if (diagnosticLoggingEnabled()) logDiagnostic("review", "native-handoff", { native: reviewPanelKind(host.rightSidebarPanel()) });
    let mounted = panels[kind];
    if (!mounted) {
      const container = document.createElement("div");
      container.className = "lyssna-review-sidebar";
      container.setAttribute("data-scroll-size-contained", "");
      const shadow = container.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = `${reviewCss}\n${kind !== "review" ? whatsNewCss : ""}\n${scrollbars}\n${dropdownCss}`;
      const panel = document.createElement("div");
      panel.className = "review-sidebar-content";
      panel.id = `lyssna-${kind}-content`;
      shadow.append(style, panel);
      mounted = panels[kind] = { container, shadow, root: host.mount(panel), panelId: panel.id };
    }
    const { container, shadow, panelId } = mounted;
    const resize = resizeReviewSidebar(container, panelId, host.rightSidebarWidth,
      kind === "review" ? "Resize Review sidebar" : kind === "pending" ? "Resize In queue sidebar" : "Resize What's New sidebar");
    shadow.prepend(resize.handle);
    sidebar = { kind, notificationSubmission, resize, placement: placeReviewSidebar(container),
      native: watchNativeSidebar(host.rightSidebarPanel, () => closeSidebar(false, "native-panel")) };
    window.addEventListener("resize", resizeSidebarLayout);
    syncSidebar();
    try { localStorage.setItem(sidebarStorage[kind], "1"); } catch { /* Storage may be unavailable. */ }
    sidebarButton(kind)?.sync(true);
    renderSidebar(kind);
  }

  function renderSidebar(kind: SidebarKind) {
    if (kind === "pending") {
      panels[kind]?.root.render(sidebar?.kind === kind && lyssnaSessionIdentity()
        ? <PendingQueuePanel host={host} onPlay={playFeedbackTrack} onClose={() => closeSidebar()} /> : <Fragment />);
      return;
    }
    if (kind === "review") {
      renderReviewPanel();
      return;
    }
    panels[kind]?.root.render(<WhatsNewPanel host={host} active={sidebar?.kind === kind} onClose={() => closeSidebar()}
      openNative={() => { closeSidebar(false); whatsNewButton?.openNative(); }} notifications={notifications}
      releaseBadge={whatsNewButton?.releaseBadge}
      onEdit={openSubmissionDraft} onReview={openNotifiedReview} onPlay={playFeedbackTrack} />);
  }

  async function openNotifiedReview(id: string, signal: AbortSignal) {
    if (readActAs()) throw new Error("Switch back to your Lyssna account to review this submission.");
    const panel = sidebar;
    const profile = cachedLyssnaProfile();
    if (!canReview(profile?.role)) throw new Error("Sign in with a Lyssna reviewer account to open this review.");
    const submission = await reviewSubmission(id);
    if (signal.aborted || !panel || sidebar !== panel || readActAs() || cachedLyssnaProfile()?.id !== profile?.id) return;
    if (submission.status !== "pending" && submission.status !== "changes_requested") acknowledgeReviewed(id);
    if (!matchesReview(reviewPreview?.submission, submission)) dismissReviewPreview();
    openSidebar("review", "feedback", submission);
  }

  function acknowledgeReviewed(id: string) {
    const entries = notifications.snapshot().entries.filter(entry => !entry.read &&
      isReviewerNotification(entry) && entry.payload?.submission_id === id);
    if (!entries.length) return;
    void notifications.acknowledge(entries.map(entry => entry.id)).catch(error => host.notifyError(String(error)));
  }

  function renderReviewPanel() {
    panels.review?.root.render(<ReviewPanel host={host} editor={reviewEditor} notifications={notifications}
      active={sidebar?.kind === "review"} preview={reviewPreview} onClose={() => closeSidebar()}
      notificationSubmission={sidebar?.notificationSubmission} onBackToFeedback={() => openSidebar("whats-new", "feedback")}
      onReviewed={acknowledgeReviewed}
      onRefresh={() => reviewButton?.refresh()} onOpen={openSubmissionDraft} onDismissPreview={dismissReviewPreview} onPlay={(uri, preview, positionMs, switchingVersion) => {
        if (!switchingVersion || spotifySongUri(host.track()?.id ?? "") !== uri)
          void playFeedbackTrack(uri, positionMs).catch(error => host.notifyError(String(error)));
        if (positionMs !== undefined && !preview) return;
        if (preview) {
          reviewPreview = preview;
          renderReviewPanel();
          void open("review-preview");
        } else dismissReviewPreview();
      }} />);
  }

  function dismissReviewPreview() {
    if (!reviewPreview) return;
    reviewPreview = undefined;
    renderReviewPanel();
    renderMainView?.();
  }

  function openSubmissionDraft(request: ReviewOpen) {
    if (reviewPreview?.exact || !matchesReview(reviewPreview?.submission, request.submission)) dismissReviewPreview();
    reviewEditor.open(request);
    if (openingSubmission) return;
    openingSubmission = true;
    void open("review-edit").finally(() => {
      openingSubmission = false;
      if (creatorOpen || !reviewEditor.request()) return;
      reviewEditor.cancel();
      host.notifyError("Couldn’t open TTML Creator. Try opening the submission again.");
    });
  }

  function openPreviewInCreator() {
    if (sidebar?.kind !== "review" || !reviewPreview || spotifySongUri(host.track()?.id ?? "") !== reviewPreview.uri) return false;
    if (!reviewPreview.edit) {
      host.notifyError("Select the current version before opening Creator.");
      return true;
    }
    openSubmissionDraft({ ...reviewPreview.edit, resumeDraft: true });
    return true;
  }

  async function playFeedbackTrack(uri: string, ms?: number) {
    feedbackSeek?.abort();
    const current = () => spotifySongUri(host.track()?.id ?? "") === uri;
    const localPlayback = () => {
      const playback = creatorWindowPlayback;
      return playback && spotifySongUri(playback.trackId) === uri ? playback : undefined;
    };
    if (ms === undefined) {
      if (!current()) await host.playTrack(uri);
      else {
        const playback = localPlayback();
        if (playback ? !playback.playing : !host.playing()) (playback?.toggle ?? host.toggle)();
      }
      return;
    }
    const controller = new AbortController();
    feedbackSeek = controller;
    if (!current()) await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        remove();
        window.clearTimeout(timeout);
        controller.signal.removeEventListener("abort", cancel);
        if (error) reject(error);
        else resolve();
      };
      const cancel = () => finish();
      const check = () => { if (current()) finish(); };
      const remove = host.watch(check);
      const timeout = window.setTimeout(() => finish(new Error("Spotify couldn’t open the song.")), 10_000);
      controller.signal.addEventListener("abort", cancel, { once: true });
      void host.playTrack(uri).then(check, () => finish(new Error("Spotify couldn’t open the song.")));
    });
    if (controller.signal.aborted || !current()) return;
    const playback = localPlayback();
    if (playback) playback.seek(ms);
    else host.seek(Math.min(host.duration() || ms, ms));
  }

  async function open(mode?: FullscreenMode | "creator" | "review-edit" | "review-preview") {
    if (mode === "creator" && !creatorOpen && openPreviewInCreator()) return;
    if (mode === "creator" && !creatorEnabled && !creatorOpen) return;
    if (mode === "review-edit" && sidebar?.kind !== (reviewEditor.request()?.submitterId ? "whats-new" : "review")) return;
    if (mode === "review-preview" && !reviewPreview) return;
    wrapped.suspend();
    pendingView = undefined;
    if (close) {
      if (mode === "review-edit") setCreator(true);
      else if (mode === "review-preview") {
        if (creatorOpen) setCreator(false, false);
        else renderMainView?.();
      }
      else if (mode === "creator") setCreator(!creatorOpen);
      else if (mode) {
        setCreator(false);
        enterFullscreen?.(mode);
      }
      else if (creatorOpen) setCreator(false);
      else close();
      return;
    }
    if (switchingLyricsView || disposed) return;
    switchingLyricsView = true;
    try { await host.leaveOtherLyricsView(); }
    catch (error) {
      console.warn("[Lyssna Lyrics] Could not leave the other lyrics view:", error);
      return;
    } finally { switchingLyricsView = false; }
    if (disposed || (mode === "review-edit" && !reviewEditor.request()) ||
      (mode === "review-preview" && !reviewPreview)) return;
    const startFullscreen = mode === "display" || mode === "cinema" ? mode : undefined;
    const parent = document.createElement("div");
    parent.className = "lyssna-lyrics-view";
    const main = startFullscreen ? null : host.mainView();
    if (startFullscreen) parent.classList.add("immersive");
    else if (!main) parent.classList.add("lyssna-full-window");
    const shadowHost = document.createElement("div");
    shadowHost.className = "lyssna-lyrics-view lyssna-lyrics-host";
    // Spotify's scrollbar observer excludes mutations inside shadow roots.
    const shadow = shadowHost.attachShadow({ mode: "open" });
    shadow.append(stylesheet.cloneNode(true), parent);
    (main ?? document.body).append(shadowHost);
    const root = host.mount(parent);
    const dismiss = (forget = true) => {
      if (forget && !unloading) rememberView(false);
      restoredFullscreenRoute = undefined;
      close = undefined;
      enterFullscreen = undefined;
      showMainSettings = undefined;
      renderMainView = undefined;
      dismissReviewPreview();
      setCreator(false);
      mainContainer = undefined;
      button?.setActive(false);
      root.unmount();
      shadowHost.remove();
      setImmersiveLyrics(false);
      setSidebarCover();
      syncNowPlaying();
    };
    close = dismiss;
    mainContainer = shadowHost;
    syncNowPlaying();
    button?.setActive(true);
    rememberView(true, readSettings().fullscreen_remember_state ? startFullscreen : undefined);
    let fullscreenRequest: FullscreenRequest | undefined;
    let settingsRequest: SettingsRequest | undefined;
    const closeView = () => dismiss();
    const placeImmersive = () => {
      // Keep Spotify's route changes from detaching the native fullscreen element.
      parent.classList.add("immersive");
      if (shadowHost.parentElement !== document.body) document.body.append(shadowHost);
    };
    const rememberFullscreen = (next: FullscreenMode | undefined, remember: boolean) => {
      if (unloading || close !== dismiss) return;
      setImmersiveLyrics(!!next);
      if (!next) {
        restoredFullscreenRoute = undefined;
        dockMainView();
      }
      rememberView(true, remember ? next : undefined);
    };
    const closeCreator = () => {
      setCreator(false);
      window.requestAnimationFrame(() => {
        if (sidebar) sidebarButton(sidebar.kind)?.focus();
        else playbarButtons?.focusCreator();
      });
    };
    renderMainView = () => root.render(<SongSheetScope><LyricsView host={host} options={options} close={closeView} parent={parent} capture={capture}
      fullscreenRequest={fullscreenRequest} settingsRequest={settingsRequest} openCreator={() => {
        if (!openPreviewInCreator()) setCreator(true);
      }}
      closeCreator={creatorOpen ? closeCreator : undefined} reviewEditor={reviewEditor}
      reviewPreview={reviewPreview} onDismissReviewPreview={dismissReviewPreview}
      onSidebarCover={setSidebarCover} onRecordingPlayback={setRecordingPlayback}
      onEnterImmersive={placeImmersive} onFullscreenChange={rememberFullscreen} /></SongSheetScope>);
    showMainSettings = (request) => {
      settingsRequest = request;
      renderMainView?.();
    };
    enterFullscreen = (next) => {
      placeImmersive();
      fullscreenRequest = { mode: next };
      renderMainView?.();
      if (next === "display" && navigator.userActivation?.isActive !== false) requestDisplayFullscreen(parent);
    };
    if (mode === "review-edit") setCreator(true);
    else if (mode === "creator" && creatorEnabled) setCreator(true);
    else if (mode === "display" || mode === "cinema") enterFullscreen(mode);
    else renderMainView();
  }

  let stopViewSwitch: () => void;
  try {
    const channel = options.hiddenVersion ? "Hidden build" : options.channel === "stable" ? undefined : channelLabels[options.channel];
    button = host.button(channel ? `Lyssna Lyrics (${channel})` : "Lyssna Lyrics", () => void open());
    stopViewSwitch = host.watchViewSwitch((source) => {
      if (unloading || restoringRoute || switchingLyricsView) return;
      const route = host.viewLocation();
      if (pendingView && source === "route" && (route === "/" || route === pendingView.route)) return;
      // Spotify reasserts its page after the plugin has already restored fullscreen.
      if (restoredFullscreenRoute && source === "route" && navigator.userActivation?.hasBeenActive === false &&
        (route === "/" || route === restoredFullscreenRoute || route === rememberedView?.route)) return;
      wrapped.suspend();
      pendingView = undefined;
      if (close) close();
      else rememberView(false);
    });
  } catch (error) {
    button?.remove();
    disposeRuntimeSettings();
    stylesheet.remove();
    throw error;
  }
  const viewButtons = playbarButtons = playbarViewButtons(host,
    (event) => {
      if (event.shiftKey && creatorOpen) openCinemaWindow();
      else void open(event.shiftKey ? "cinema" : "display");
    },
    pictureInPicture ? () => void openDetached("popout").catch((error) => {
      console.warn("[Lyssna Lyrics] Could not open pop-out", error);
      host.notifyError("Spotify couldn’t open the lyrics pop-out.");
    }) : undefined,
    openCinemaWindow,
    () => void open("creator"),
  );
  const openFullscreenShortcut = (event: KeyboardEvent) => {
    if (close || closeProfileSettings || switchingLyricsView || document.fullscreenElement ||
      !isFullscreenShortcut(event) || !readSettings().fullscreen_f_shortcut ||
      document.querySelector(".lyssna-wrapped-host:not(.lyssna-wrapped-suspended)")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void open("display");
  };
  document.addEventListener("keydown", openFullscreenShortcut);
  const stopProfileSettings = host.profileMenuItem("Lyssna Lyrics settings", openProfileSettings);
  const uploadAs = uploadAsTopbar(host);
  whatsNewButton = whatsNewTopbar(() => {
    if (sidebar?.kind === "whats-new") closeSidebar(true, "toolbar");
    else {
      openSidebar("whats-new", "toolbar");
      void notifications.refresh().catch(() => {});
    }
  }, notifications, host);
  pendingButton = pendingTopbar(host, () => {
    if (!lyssnaSessionIdentity()) return host.notifyError("Sign in to Lyssna to see the queue.");
    if (sidebar?.kind === "pending") closeSidebar(true, "toolbar");
    else openSidebar("pending", "toolbar");
  }, () => {
    if (sidebar?.kind === "pending") closeSidebar(false, "account");
    disposeSidebarPanel("pending");
  });
  reviewButton = reviewTopbar(host, () => {
    if (sidebar?.kind === "review") closeSidebar(true, "toolbar");
    else {
      openSidebar("review", "toolbar");
      reviewButton?.refresh();
    }
  }, () => {
    if (sidebar?.kind === "review") closeSidebar(false, "account");
    disposeSidebarPanel("review");
    if (!reviewEditor.request()?.submitterId) reviewEditor.cancel();
    dismissReviewPreview();
    if (!creatorEnabled && sidebar?.kind !== "whats-new") setCreator(false);
  }, () => {
    try { if (!sidebar && localStorage.getItem(sidebarStorage.review) === "1") openSidebar("review", "restore"); }
    catch { /* Storage may be unavailable. */ }
  });
  try {
    if (localStorage.getItem(sidebarStorage["whats-new"]) === "1") openSidebar("whats-new", "restore");
    else if (localStorage.getItem(sidebarStorage.pending) === "1") openSidebar("pending", "restore");
  }
  catch { /* Storage may be unavailable. */ }
  const stopReleaseNotices = startReleaseNotices(host, options, notifications);
  const stopEnhancementStartup = startEnhancements(host, capture.recordings.remove);
  void recoverExports(host).catch(() => host.notifyError("Could not check interrupted exports."));
  const stopLocalPlaylistPlayback = startLocalPlaylistPlayback(host);
  const stopPerformanceAdviser = startPerformanceAdviser(host);
  const stopVolumeDrag = startVolumeDragController(host);
  keepTemporaryLyricsFor(host.track()?.id);
  const stopTemporaryTrack = host.watch(() => keepTemporaryLyricsFor(host.track()?.id));
  const stopLyssnaListens = trackLyssnaListens(host);
  const reportApiNotice = (event: Event) => host.notifyError((event as CustomEvent<string>).detail);
  window.addEventListener(lyssnaApiNotice, reportApiNotice);
  const beginUnload = () => { unloading = true; void capture.stop(); };
  const resumePage = (event: PageTransitionEvent) => {
    if (event.persisted) {
      unloading = false;
      syncHost();
    }
  };
  window.addEventListener("pagehide", beginUnload);
  window.addEventListener("pageshow", resumePage);
  const updateActivity = () => setWindowActivity({ minimized: document.hidden, focused: document.hasFocus() });
  document.addEventListener("visibilitychange", updateActivity);
  window.addEventListener("focus", updateActivity);
  window.addEventListener("blur", updateActivity);
  updateActivity();

  // The sidebar and playbar can still intersect the viewport underneath
  // cinema or native fullscreen. Release their hidden canvases and decoders.
  function setImmersiveLyrics(active: boolean) {
    if (immersiveLyrics === active) return;
    immersiveLyrics = active;
    // This can run from a layout effect. Unmount sibling roots after commit.
    queueMicrotask(() => {
      if (disposed || unloading || immersiveLyrics !== active) return;
      const panel = findNowPlaying();
      syncBackdrop(panel);
      syncSpotifyMotion?.(panel);
    });
  }
  function syncBackdrop(panel: HTMLElement | null) {
    if (immersiveLyrics) panel = null;
    if (panel?.querySelector(":scope > :is(.lyssna-dynamic-bg, .spicy-dynamic-bg)")) panel = null;
    if (backdrop && backdrop.panel === panel && backdrop.container.parentElement === panel) return;
    backdrop?.dispose();
    backdrop = undefined;
    if (!panel) return;
    const container = document.createElement("div");
    container.className = "lyssna-lyrics-view lyssna-npv-backdrop";
    container.setAttribute("aria-hidden", "true");
    panel.prepend(container);
    const root = host.mount(container);
    root.render(<NowPlayingBackdrop host={host} panel={panel} />);
    backdrop = { panel, container, dispose() { root.unmount(); container.remove(); } };
  }

  const spotifyMotion = spotifyMotionCovers(host);
  const motionPrefetch = startMotionArtworkPrefetch(host, () => showSpotifyMotion);
  window.addEventListener(settingsEvent, motionPrefetch.sync);
  const artistCard = nowPlayingArtistCard(host);
  const peek = nowPlayingPeek(host.playing);
  syncSpotifyMotion = (panel = findNowPlaying()) => {
    const visible = showSpotifyMotion && !immersiveLyrics;
    spotifyMotion.sync(visible, visible ? findPlaybarCover() : null,
      visible && !sidebarCover ? findNowPlayingCover(panel) : null);
  };

  function attachCard(panel: HTMLElement | null) {
    if (panel?.querySelector("#LyssnaLyricsNPVCard, #SpicyLyricsNPVCard")) panel = null;
    if (card && panel !== card.panel) {
      card.dispose();
      card = undefined;
    }
    if (!panel) return;
    if (!card) {
      const container = document.createElement("div");
      container.className = "lyssna-lyrics-view lyssna-npv";
      // Keep Spotify's card hidden until Lyssna's first lookup has settled.
      panel.classList.toggle("lyssna-npv-replace-lyrics", !!host.track() && !readSettings().lyrics_hide_npv);
      placeNowPlayingPreview(panel, container);
      const root = host.mount(container);
      let mounted = true;
      const openLyrics = () => { if (!close) void open(); };
      const expand = (expanded: boolean) => {
        if (!mounted || container.classList.contains("lyssna-npv-expanded") === expanded) return;
        container.classList.toggle("lyssna-npv-expanded", expanded);
        panel.classList.toggle("lyssna-npv-expanded-panel", expanded);
        if (expanded) panel.append(container);
        else placeNowPlayingPreview(panel, container);
      };
      card = { panel, container,
        dispose() {
          mounted = false;
          panel.classList.remove("lyssna-npv-expanded-panel", "lyssna-npv-replace-lyrics");
          root.unmount();
          container.remove();
        },
      };
      root.render(<SongSheetScope><NowPlayingCard host={host} panel={panel} open={openLyrics} expand={expand} /></SongSheetScope>);
    } else if (card.container.classList.contains("lyssna-npv-expanded")) {
      if (card.container.parentElement !== panel) panel.append(card.container);
    } else placeNowPlayingPreview(panel, card.container);
  }
  function syncNowPlaying(panel = findNowPlaying()) {
    if (disposed) return;
    const lyricsOpen = !!(mainContainer || detached);
    wrapped.setNowPlayingPanel(lyricsOpen ? null : panel);
    const mute = lyricsOpen ? panel ?? undefined : undefined;
    if (mute !== mutedPreviewPanel) {
      mutedPreviewPanel?.classList.remove("lyssna-npv-hide-lyrics");
      mute?.classList.add("lyssna-npv-hide-lyrics");
      mutedPreviewPanel = mute;
    }
    attachCard(lyricsOpen ? null : panel);
  }
  function dockMainView() {
    const view = mainContainer?.shadowRoot?.querySelector(".lyssna-lyrics-view");
    if (!mainContainer || !view || view.classList.contains("immersive")) return;
    const main = host.mainView();
    if (main && mainContainer.parentElement !== main) main.append(mainContainer);
    view.classList.toggle("lyssna-full-window", mainContainer.parentElement === document.body);
  }
  function syncHost() {
    if (unloading) return;
    wrapped.sync();
    syncPlaybar();
    uploadAs.sync();
    connection?.sync();
    reviewButton?.sync(sidebar?.kind === "review");
    whatsNewButton?.sync(sidebar?.kind === "whats-new");
    pendingButton?.sync(sidebar?.kind === "pending");
    syncSidebar();
    if (pendingView) restoreView();
    else if (!rememberedView && !switchingLyricsView && host.viewLocation()) rememberView(false);
    dockMainView();
    const panel = peek.sync();
    syncBackdrop(panel);
    syncNowPlaying(panel);
    artistCard.sync(panel);
    sidebarArtwork.sync(panel, sidebarCover);
    syncSpotifyMotion?.(panel);
  }
  let groupHostUpdates = lyssnaPerformanceEnabled();
  let hostSyncFrame = 0;
  const stopHostUpdateSettings = subscribeSettings(() => {
    groupHostUpdates = lyssnaPerformanceEnabled();
    if (!groupHostUpdates && hostSyncFrame) {
      window.cancelAnimationFrame(hostSyncFrame);
      hostSyncFrame = 0;
      syncHost();
    }
  });
  const observer = new MutationObserver((records) => {
    if (!groupHostUpdates) return syncHost();
    if (hostSyncFrame || records.every(({ target }) =>
      target instanceof Element && target.closest(".lyssna-lyrics-view"))) return;
    hostSyncFrame = window.requestAnimationFrame(() => {
      hostSyncFrame = 0;
      syncHost();
    });
  });
  // Closing and reopening Peek can change only the sidebar marker, with
  // no child list mutation to trigger teardown or remount the preview.
  observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ["data-spotify-plus-peek-hidden"] });
  let stopCreatorRepeatRecovery: (() => void) | undefined;
  function recoverPlayback() {
    stopCreatorRepeatRecovery?.();
    stopCreatorRepeatRecovery = undefined;
    if (!playbackIsLocal()) return;
    stopCreatorRepeatRecovery = startCreatorRepeatRecovery(host);
    restoreCreatorPlaybackTransitions(host);
  }
  const stopDeviceWatch = watchLocalPlayback(recoverPlayback);
  recoverPlayback();
  syncHost();
  const stopPresence = startLyssnaPresence();
  const stopBeatSaberLyrics = startBeatSaberLyrics(host);
  return {
    dispose() {
      disposed = true;
      previewNewYear(false);
      stopBeatSaberLyrics();
      stopPresence();
      stopDeviceWatch();
      stopCreatorRepeatRecovery?.();
      stopReleaseNotices();
      observer.disconnect();
      wrapped.dispose();
      window.cancelAnimationFrame(hostSyncFrame);
      stopHostUpdateSettings();
      stopPerformanceAdviser();
      stopVolumeDrag();
      stopLocalPlaylistPlayback();
      stopViewSwitch();
      card?.dispose();
      backdrop?.dispose();
      mutedPreviewPanel?.classList.remove("lyssna-npv-hide-lyrics");
      detached?.dismiss();
      close?.(false);
      closeProfileSettings?.();
      stopProfileSettings();
      uploadAs.dispose();
      connection?.dispose();
      button?.remove();
      reviewButton?.dispose();
      whatsNewButton?.dispose();
      pendingButton?.dispose();
      stopSubmissionPlaylist();
      notifications.dispose();
      feedbackSeek?.abort();
      disposeSidebarPanel("review");
      disposeSidebarPanel("whats-new");
      disposeSidebarPanel("pending");
      viewButtons.dispose();
      spotifyMotion.dispose();
      motionPrefetch.dispose();
      window.removeEventListener(settingsEvent, motionPrefetch.sync);
      artistCard.dispose();
      sidebarArtwork.dispose();
      peek.dispose();
      disposeRuntimeSettings();
      stopPausedSeekbar();
      document.documentElement.classList.remove("lyssna-playback-paused");
      stopEnhancementStartup();
      stopTemporaryTrack();
      stopLyssnaListens();
      clearSourceCache();
      window.removeEventListener(lyssnaApiNotice, reportApiNotice);
      window.removeEventListener("pagehide", beginUnload);
      window.removeEventListener("pageshow", resumePage);
      document.removeEventListener("keydown", openFullscreenShortcut);
      document.removeEventListener("visibilitychange", updateActivity);
      window.removeEventListener("focus", updateActivity);
      window.removeEventListener("blur", updateActivity);
      stylesheet.remove();
    },
    open: () => { if (!close) void open(); },
  };
}
