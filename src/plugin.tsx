import { getHost, type Host, type Root } from "./host";
import { startBeatSaberLyrics } from "./beatsaber-lyrics";
import { diagnosticLoggingEnabled, logDiagnostic, setDiagnosticLogging } from "./diagnostics";
import { spotifySongUri } from "./spotify-song";
import { setFrameCap } from "./lyssna/frame-cap";
import type { Lyrics } from "./lyssna/types";
import { setWindowActivity } from "./lyssna/window-activity";
import { readSettings, saveSettings, settingsEvent, type Settings } from "./settings";
import { channelLabels, SettingsPanel, type BuildOptions } from "./settings-panel";
import { applySettingsReset, takeSettingsReset } from "./settings-reset";
import { copySpotifyFonts } from "./font-settings";
import { keepTemporaryLyricsFor } from "./local-lyrics";
import { clearSourceCache } from "./lyric-sources";
import { SongSheetScope } from "./song-sheet";
import { preloadAdminEffects } from "./seasonal-loader";
import { previewNewYear } from "./new-year";
import { recoverNewYearVolume } from "./new-year-volume";
import { startLyssnaPresence } from "./lyssna-presence";
import { findNowPlaying, findNowPlayingCover, findPlaybarCover, nowPlayingArtistCard, nowPlayingArtwork, nowPlayingPeek, placeNowPlayingPreview } from "./now-playing";
import { usePlayback } from "./playback";
import { pictureInPicture } from "./popout";
import { startEnhancements } from "./enhancements";
import { recoverExports } from "./creator/stored-export";
import { startPlaylistRecordings } from "./creator/playlist-recordings";
import { startLocalPlaylistPlayback } from "./enhancements/features/localPlaylistPlayback";
import { closeSpotifyRightSidebar } from "./enhancements/features/disablePeek";
import { closeDevicePicker } from "./enhancements/features/devicePicker";
import { lyssnaPerformanceEnabled, subscribeSettings } from "./enhancements/config";
import { startVolumeDragController } from "./enhancements/features/volumeDrag";
import { startPerformanceAdviser } from "./enhancements/features/performanceAdviser";
import { deferMarketplaceCatalog } from "./enhancements/features/marketplaceCatalog";
import { importPluginPreferences } from "./plugin-preferences-import";
import { uploadAsTopbar } from "./upload-as-topbar";
import { playbarViewButtons } from "./playbar-fullscreen";
import { findPlaybarControls } from "./playbar-controls";
import { readViewSession, saveViewSession, type FullscreenMode } from "./view-session";
import { lyssnaApiNotice, prepareLyricGuides } from "./lyssna-api";
import { type CreatorPlayback } from "./creator/surface";
import { createReviewEditor, matchesReview, type ReviewOpen, type ReviewPreview } from "./creator/review-editor";
import { ReviewPanel } from "./creator/review-panel";
import { canReview, reviewSubmission, type ReviewSubmission } from "./creator/review-api";
import { placeReviewSidebar, resizeReviewSidebar, reviewPanelKind, watchNativeSidebar } from "./creator/review-sidebar";
import { reviewTopbar } from "./creator/review-topbar";
import { whatsNewTopbar } from "./whats-new-topbar";
import { WhatsNewPanel } from "./whats-new-releases";
import { connectionTopbar } from "./connection-status";
import { startWrapped } from "./wrapped-view";
import { startLyssnaNotifications } from "./lyssna-notifications";
import { startSubmissionPlaylist } from "./submission-playlist";
import { startCloudSettings } from "./cloud-settings";
import { cachedLyssnaProfile, lyssnaSessionIdentity } from "./lyssna-account";
import { readActAs } from "./lyssna-act-as";
import { isReviewerNotification } from "./creator/submission-feedback";
import { playbackIsLocal, watchLocalPlayback } from "./spotify-connect";
import { startCreatorRepeatRecovery } from "./creator/repeat";
import { restoreCreatorPlaybackTransitions } from "./creator/playback-transitions";
import { createSpotifyCapture, type SpotifyCapture } from "./creator/spotify-capture";
import { clearLegacySpectrogramsOnUpgrade } from "./creator/spectrum-storage";
import { PlaybarRecorder } from "./creator/auto-record";
import { publishDraftPreview } from "./creator/ttml-working";
import { trackLyssnaListens } from "./lyssna-plays";
import { startMotionArtworkPrefetch } from "./motion-artwork";
import { acceptedTerms, startReleaseNotices, startTermsConsent } from "./release-notices";
import { initializeSettingsBadges } from "./settings-badges";
import fontCss from "./fonts/fonts.css?inline";
import sheetFonts from "./fonts/sheet-fonts.css?inline";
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
import { useLiveSettings } from "./use-live-settings";
import { WrappedCaptions } from "./track-lyrics";
import { NowPlayingCard, NowPlayingBackdrop, spotifyMotionCovers } from "./now-playing-card";
import { LyricsView, PopoutView, isFullscreenShortcut, requestDisplayFullscreen, type FullscreenRequest, type SettingsRequest } from "./lyrics-view";

const popupGlassAttribute = "data-lyssna-liquid-glass";
const sidebarStorage = { review: "lyssna-lyrics.review-sidebar-open", "whats-new": "lyssna-lyrics.whats-new-sidebar-open" };
type SidebarKind = keyof typeof sidebarStorage;

function ProfileSettings({ host, options, close, capture, request }: {
  host: Host; options: BuildOptions; close(): void; capture: SpotifyCapture; request: SettingsRequest;
}) {
  const settings = useLiveSettings();
  const { track } = usePlayback(host);
  return <SettingsPanel host={host} settings={settings} change={(patch) => saveSettings({ ...readSettings(), ...patch })}
    removeRecording={uri => capture.recordings.remove(uri, true)}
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
  prepareLyricGuides();
  initializeSettingsBadges(options.hiddenVersion ?? options.channels[options.channel]);
  const capture = createSpotifyCapture(host);
  const stopAdminEffects = preloadAdminEffects();
  const notifications = startLyssnaNotifications();
  const stopSubmissionPlaylist = startSubmissionPlaylist(host, notifications);
  importPluginPreferences();
  const stopCloudSettings = startCloudSettings();
  const stylesheet = document.createElement("style");
  stylesheet.textContent = `${fontCss}\n${sheetFonts}\n${desktopCss}\n${settingsCss}\n${ttmlCss}\n${meterCss}\n${viewCss}\n${scrollbars}\n${windowDragCss}\n${dropdownCss}`;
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
  const sidebarButton = (kind: SidebarKind) => kind === "review" ? reviewButton : whatsNewButton;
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
    capture.setRecordingMode(creatorOpen, autoRecord, settings.recording_retry_missing);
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

  function openSidebar(kind: SidebarKind, source: "toolbar" | "restore") {
    if (kind === "review" && !lyssnaSessionIdentity()) return;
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
      style.textContent = `${reviewCss}\n${whatsNewCss}\n${scrollbars}\n${dropdownCss}`;
      const panel = document.createElement("div");
      panel.className = "review-sidebar-content";
      panel.id = `lyssna-${kind}-content`;
      shadow.append(style, panel);
      mounted = panels[kind] = { container, shadow, root: host.mount(panel), panelId: panel.id };
    }
    const { container, shadow, panelId } = mounted;
    const resize = resizeReviewSidebar(container, panelId, host.rightSidebarWidth,
      kind === "review" ? "Resize Lyssna clipboard" : "Resize What's New sidebar");
    shadow.prepend(resize.handle);
    sidebar = { kind, resize, placement: placeReviewSidebar(container),
      native: watchNativeSidebar(host.rightSidebarPanel, () => closeSidebar(false, "native-panel")) };
    window.addEventListener("resize", resizeSidebarLayout);
    syncSidebar();
    try { localStorage.setItem(sidebarStorage[kind], "1"); } catch { /* Storage may be unavailable. */ }
    sidebarButton(kind)?.sync(true);
    renderSidebar(kind);
  }

  function renderSidebar(kind: SidebarKind) {
    if (kind === "review") return renderReviewPanel();
    panels[kind]?.root.render(<WhatsNewPanel host={host} active={sidebar?.kind === kind}
      releaseBadge={whatsNewButton?.releaseBadge} onClose={() => closeSidebar()}
      openNative={() => { closeSidebar(false); whatsNewButton?.openNative(); }} />);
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
    panel.notificationSubmission = submission;
    renderReviewPanel();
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
      notificationSubmission={sidebar?.notificationSubmission} onFeedbackReview={openNotifiedReview} onFeedbackPlay={playFeedbackTrack}
      onReviewed={acknowledgeReviewed}
      onOpen={openSubmissionDraft} onDismissPreview={dismissReviewPreview} onPlay={(uri, preview, positionMs, switchingVersion) => {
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
    if (mode === "review-edit" && sidebar?.kind !== "review") return;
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
    else openSidebar("whats-new", "toolbar");
  }, host);
  try { if (localStorage.getItem(sidebarStorage["whats-new"]) === "1") openSidebar("whats-new", "restore"); }
  catch { /* Storage may be unavailable. */ }
  reviewButton = reviewTopbar(host, notifications, () => {
    if (sidebar?.kind === "review") closeSidebar(true, "toolbar");
    else openSidebar("review", "toolbar");
  }, () => {
    if (sidebar?.kind === "review") closeSidebar(false, "account");
    disposeSidebarPanel("review");
    reviewEditor.cancel();
    dismissReviewPreview();
    if (!creatorEnabled) setCreator(false);
  }, () => {
    try { if (!sidebar && localStorage.getItem(sidebarStorage.review) === "1") openSidebar("review", "restore"); }
    catch { /* Storage may be unavailable. */ }
  });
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
    recoverNewYearVolume(host);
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
      stopAdminEffects();
      previewNewYear(false);
      stopBeatSaberLyrics();
      stopPresence();
      stopDeviceWatch();
      stopCreatorRepeatRecovery?.();
      capture.disposeOutputGuard();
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
      stopSubmissionPlaylist();
      stopCloudSettings();
      notifications.dispose();
      feedbackSeek?.abort();
      disposeSidebarPanel("review");
      disposeSidebarPanel("whats-new");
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
