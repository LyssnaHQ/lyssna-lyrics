import { useTrackLyrics } from "./use-track-lyrics";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { ListMusic, Music2, Settings as GearIcon, X } from "lucide-react";
import { type CanvasInfo, type Host } from "./host";
import { spotifySongUri } from "./spotify-song";
import { useArtworkColor } from "./lyssna/artwork-color";
import { Ambience } from "./lyssna/ambience";
import { rainbowMode } from "./lyssna/rainbow-text";
import type { VisualiserFrame } from "./lyssna/visualiser-frame";
import { CinemaModeIcon, CompactIcon, FullScreenIcon, HideArtworkIcon, RetryIcon, SwapSidesIcon, UploadIcon, WordSyncIcon } from "./lyssna/toolbar-icons";
import type { Lyrics } from "./lyssna/types";
import { setWindowPosition } from "./lyssna/window-activity";
import { escapeDestination, readSettings, saveSettings, type Settings } from "./settings";
import { SettingsPanel, type BuildOptions } from "./settings-panel";
import { appFontStyles, useLyricSizeStyles } from "./font-settings";
import { downloadTtml, listLocalLyrics, removeLocalLyrics } from "./local-lyrics";
import { LoadTtml } from "./lyssna/load-ttml";
import { useReviewerSettings } from "./ttml-reviewer";
import { attachBulkLyrics, importLyricFile, loadBulkLyrics } from "./ttml-import";
import { refreshLyrics } from "./lyric-sources";
import { CanvasArtwork, CanvasBackdrop, placeholderArtwork, SpotifyVisualiser, TrackArtwork, useCanvas } from "./spotify-artwork";
import { SeasonalEffects } from "./seasonal-loader";
import { useWinter } from "./new-year";
import { TrackMetadata } from "./track-metadata";
import { usePlayback } from "./playback";
import { LyricsPopout } from "./popout";
import { nativePlayPauseButton, playbarSelector } from "./playbar-controls";
import { quickEffects, QuickEffectPicker, SongSourcePicker, type QuickEffectChoice } from "./quick-effects";
import { DJ_COVER, DJInterlude } from "./dj-interlude";
import { type FullscreenMode } from "./view-session";
import { submitLyssnaTtml, type SubmissionFeedback } from "./lyssna-submission";
import { SubmissionNotice, useSubmissionNotice } from "./submission-notice";
import { FeedbackNotice } from "./feedback-notice";
import { useLocalTrackIsrc } from "./local-track-isrc";
import { useFirstUploadNotice } from "./first-upload-notice";
import { CreatorSurface, type CreatorPlayback } from "./creator/surface";
import { useReviewComments, type ReviewEditor, type ReviewPreview } from "./creator/review-editor";
import { IS_MAC } from "./creator/environment";
import { useCreatorRepeat } from "./creator/repeat";
import { type SpotifyCapture } from "./creator/spotify-capture";
import { toLyrics } from "./creator/ttml-creator-model";
import { dismissDraft, useDraftPreview } from "./creator/ttml-working";
import { MotionArtwork, useAlbumMotionArtwork, type ReadyMotionCover } from "./motion-artwork";
import { useLiveSettings } from "./use-live-settings";
import { TrackLyrics, MissingLyrics } from "./track-lyrics";
import { FullscreenControls } from "./fullscreen-controls";

type DetachedPreview = { playback?: CreatorPlayback };

export function PopoutView({ host, view, close, preview }: { host: Host; view: Window; close: () => void; preview?: DetachedPreview }) {
  const { track, playing: spotifyPlaying, narrating } = usePlayback(host, true);
  const draft = useDraftPreview(preview && track ? spotifySongUri(track.id) : undefined, true)?.lyrics;
  useCreatorRepeat(host, host.notifyError, !!draft, draft ? track?.id : undefined);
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

export type FullscreenRequest = { mode: FullscreenMode };
const noReviewSubscription = () => () => {};
const noReviewDraft = () => undefined;
export type SettingsRequest = { page: "settings" | "storage"; trigger?: HTMLElement | null };

export function requestDisplayFullscreen(parent: HTMLElement, onError?: () => void) {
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

export function isFullscreenShortcut(event: KeyboardEvent) {
  if (event.key.toLowerCase() !== "f" || event.defaultPrevented || event.repeat || event.isComposing ||
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  return !event.composedPath().some(target => {
    const element = target as HTMLElement;
    return element.isContentEditable || element.matches?.("input, textarea, select, [role='textbox'], [role='combobox'], dialog, [role='dialog'], [role='menu']");
  });
}

export function LyricsView({ host, options, close, parent, view = window, fullscreenRequest, settingsRequest,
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
  // Preview can outlive the editor, including while comparing the original.
  const previewing = !!trackId && !!preview;
  useCreatorRepeat(host, host.notifyError, reviewing || showCreator || previewing,
    reviewing || previewing ? trackId : undefined);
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
  const displayedPreview = useMemo(() => draft && submittedLyrics
    ? { ...draft, credit: "Lyssna Reviews" } : draft, [draft, submittedLyrics]);
  // Uncurated lyrics could put the same pending submission on both sides of a review.
  const lookupSettings = showingOriginal && submittedLyrics && preferences.lyrics_display_uncurated
    ? { ...preferences, lyrics_display_uncurated: false } : preferences;
  const foundLyrics = useTrackLyrics(track, duration, view, lookupSettings, host, {
    seasonal: preferences.lyrics_snowfall && !showCreator,
    paused: !!displayedPreview,
  });
  const lyrics = displayedPreview ?? foundLyrics.lyrics;
  const winter = useWinter(view, !!track && !narrating && !showCreator && settings.lyrics_snowfall,
    settings.lyrics_snow_all, track?.id, foundLyrics.gimmicks?.winter);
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
    if (lyricsPage.current.dataset.tools !== "awake") lyricsPage.current.dataset.tools = "awake";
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

  function finishExit(destination: ReturnType<typeof escapeDestination>) {
    resumeAfterReopen.current = false;
    if (destination === "fully") close();
    else setFullscreenMode(destination === "cinema" ? "cinema" : undefined);
  }

  function leaveFullscreen(destination: ReturnType<typeof escapeDestination> = "fullscreen") {
    if (leaving) return;
    const finish = async () => {
      try {
        await exitDisplayFullscreen();
        finishExit(destination);
      } catch {
        // Stay in fullscreen if Spotify rejects the exit.
      } finally {
        setLeaving(false);
      }
    };
    if (destination !== "cinema" && settings.fullscreen_animate_close && !settings.reduce_motion) {
      setLeaving(true);
      timer.current = view.setTimeout(finish, 180);
    } else void finish();
  }

  function toggleFullscreen(mode: FullscreenMode) {
    if (externalCinema) {
      if (parent.matches(":fullscreen")) void exitDisplayFullscreen().catch(() => {});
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
    let pendingExit = 0;
    const noteWindowHidden = () => {
      if (page.hidden) {
        resumeAfterReopen.current = true;
        view.clearTimeout(pendingExit);
      }
    };
    const sync = () => {
      const active = parent.matches(":fullscreen");
      setDisplayFullscreen(active);
      if (active) {
        view.clearTimeout(pendingExit);
        resumeAfterReopen.current = page.hidden;
      }
      if (wasFullscreen && !active) {
        const exitedByView = exitingDisplay.current;
        exitingDisplay.current = false;
        // Chromium can consume Escape without sending a keydown. Remembering
        // fullscreen only applies to hiding Spotify, not an intentional exit.
        if (!exitedByView) {
          view.clearTimeout(timer.current);
          setLeaving(false);
          const preferences = readSettings();
          const destination = escapeDestination(preferences);
          if (externalCinema) {
            if (destination === "fully" && !page.hidden) close();
          } else if (preferences.fullscreen_remember_state) {
            // Spotify sometimes sends visibilitychange just after fullscreenchange.
            if (!page.hidden) pendingExit = view.setTimeout(() => {
              if (!page.hidden && !parent.matches(":fullscreen")) finishExit(destination);
            }, 100);
          } else finishExit(destination);
        }
      }
      wasFullscreen = active;
    };
    page.addEventListener("fullscreenchange", sync);
    if (!externalCinema) page.addEventListener("visibilitychange", noteWindowHidden);
    sync();
    return () => {
      view.clearTimeout(pendingExit);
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
      else if (event.repeat) return;
      else if (!fullscreen) close();
      else {
        const destination = escapeDestination(settings);
        if (externalCinema && destination !== "fully") toggleFullscreen("display");
        else leaveFullscreen(destination === "cinema" && cinemaFullscreen ? "fullscreen" : destination);
      }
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
    data-mac-ambience={IS_MAC && hasAmbience && !canvasBackdrop || undefined}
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
    removeRecording: (uri: string) => capture.recordings.remove(uri, true),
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
        reviewEditor={reviewEditor} previewing={keepCreator} reviewing={reviewing}
        capture={capture}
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
            showingOriginal ? "Showing original lyrics"
            : submittedLyrics ? "Showing the review preview" : "Showing your TTML draft"}</span>
          {!review?.historical && (review || preferences.ttml_creator) && openCreator && <button type="button" onClick={() => {
            if (fullscreen && !externalCinema) leaveFullscreen();
            openCreator();
          }}>{review && !currentReviewDraft ? "Open in Creator" : "Back to Creator"}</button>}
          {!review?.exact && <button type="button" aria-pressed={showingOriginal} onClick={() => setShowingOriginal(value => !value)}>
            Original Lyrics
          </button>}
          <button type="button" aria-pressed={draftReviewer} onClick={() => setReviewerOverride(!draftReviewer)}>Reviewer mode</button>
        </div>}
      </> : <div className="lyrics-message"><Music2 /><h2>Play something you love</h2><p>Your lyrics will appear here.</p></div>)}
      {track && showVisualiser && <SpotifyVisualiser key={track.id} host={host} trackId={track.id}
        opacity={settings.lyrics_visualiser_opacity} lyrics={lyrics} playing={playing} capture={capture} motion={visualiser} read={localPlayback?.read} />}
      {track && !narrating && (settings.lyrics_snowfall || settings.lyrics_new_year_countdown || settings.lyrics_new_year_fireworks) &&
        <SeasonalEffects snowfall={winter} settings={settings} view={view}
          host={host} trackId={track.id} playing={playing} capture={capture} lyrics={lyrics} read={localPlayback?.read} />}
      {!toolbarOnCover && toolbar}
      {resumeDisplay && !leaving && !showSettings && !showTtml && !shownQuickPicker &&
        <button type="button" className="lyrics-resume-fullscreen" onClick={() => requestDisplayFullscreen(parent,
          () => host.notifyError("Spotify couldn't enter full screen."))}><FullScreenIcon />Resume full screen</button>}
      {!showSettings && notice && <FeedbackNotice className="lyssna-popout-error" tone="success">{notice}</FeedbackNotice>}
      {!artworkDock && playback}
      {!narrating && track && instrumental && !instrumentalCanvas && instrumentalNote}
    </section>}
    {!showCreator && showTtml && <LoadTtml song={track ? track.title || "Unknown song" : undefined}
      localRecording={track?.local ? { track, duration, host, isrc: localIsrc } : undefined}
      glass={settings.liquid_glass} style={fonts}
      reviewer={preferences.ttml_reviewer} onReviewer={(ttml_reviewer) => change({ ttml_reviewer })}
      onSubmit={async (file) => {
        if (!track) throw new Error("Play the song you want to submit lyrics for.");
        const target = track.local ? { ...track, isrc: localIsrc } : track;
        const result = await submitLyssnaTtml(file, target, host, confirmFirstUpload);
        if (!result) return;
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
