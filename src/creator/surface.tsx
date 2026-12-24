import { playbackIsLocal, useLocalDevice } from "../spotify-connect";
import { diagnosticLoggingEnabled, logCreatorTiming } from "../diagnostics";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { Wand2, X } from "lucide-react";
import { Toggle } from "../lyssna/setting-row";
import type { Host, Track as SpotifyTrack } from "../host";
import { spotifySongKey, spotifySongUri } from "../spotify-song";
import type { Settings } from "../settings";
import type { RenderCreatorSettings } from "../settings-panel";
import { usePlayback, waitForPlayer } from "../playback";
import { TrackArtwork } from "../spotify-artwork";
import { InstrumentalAction } from "../instrumental-actions";
import { enabledSources, type LyricSource } from "../lyric-sources";
import { useLocalTrackIsrc } from "../local-track-isrc";
import { lyricsChanged, parseLocalTtml, saveLocalLyrics, ttmlLinesInSourceOrder } from "../local-lyrics";
import { displayLyrics, needsWordSync } from "../word-sync";
import type { Lyrics } from "../lyssna/types";
import { LyricsDisplay } from "../lyssna/renderer";
import { rainbowMode } from "../lyssna/rainbow-text";
import { useLyricLanguageDisplay } from "../lyssna/translated-lyrics";
import { Ambience } from "../lyssna/ambience";
import { fromLrc } from "../lrc";
import { submitLyssnaTtml, type SubmissionFeedback } from "../lyssna-submission";
import { lyssnaInstallReady } from "../lyssna-api";
import { pageZoom, useDisplayScale } from "../display-scale";
import { IS_MAC, CreatorEnvironment, type CreatorEnvironmentValue, type CreatorScrub } from "./environment";
import { couldBeComplete, readRecordedClip, recordedCoverage, previousPercent, recordingPercent, savedAudioCleared, type RecordingCoverage, type SavedRecording } from "./captured-replay";
import { recordedAudioSaved, type SpotifyCapture } from "./spotify-capture";
import { recordingExportEnabled, type RecordingFormat } from "./recording-export";
import { exportSection } from "./stored-export";
import { creatorSongEdge, useCreatorPlaybar } from "./playbar";
import { useCreatorPlaybackTransitions } from "./playback-transitions";
import { creatorPreferenceEvent } from "./preference-event";
import { automationKey, readAutomationStart, saveAutomationStart } from "./automations";
import { createCreatorPlaybackClock } from "./playback-clock";
import { createEditorAudioVolume, importedAudioBoostDb } from "./editor-audio-volume";
import { scheduleEditorAudioClip, type EditorAudioClip } from "./editor-audio-clip";
import { legacyRecordingGain, spotifyVolumeGain, usesMeasuredSpotifyVolume } from "./spotify-volume-curve";
import { creatorPitchSpectrum, creatorSpectrum, creatorWaveform } from "./audio";
import { findCreatorTempos } from "./recorded-spectrum";
import { readSpotifyBeat, resolveTempoCandidates, type TapFit } from "./beat-tempo";
import { TtmlCreator } from "./ttml-creator";
import type { ReviewEditor } from "./review-editor";
import { currentCreatorLyrics, within } from "./current-lyrics";
import { dismissDraft } from "./ttml-working";
import type { CreatorState, PlayerRequest, Track } from "./types";
import css from "./ttml-creator.css?inline";
import submitCss from "./submit-check.css?inline";
import meterCss from "./recording-meter.css?inline";
import { useRecordingKey } from "./recording-meter";

function CreatorPreviewLyrics({ lyrics, ...props }: ComponentProps<typeof LyricsDisplay>) {
  const displayed = useLyricLanguageDisplay(lyrics, props.settings);
  return <LyricsDisplay {...props} lyrics={displayed ?? lyrics} />;
}

type EditorAudio = {
  uri: string;
  url: string;
  name?: string;
  buffer?: AudioBuffer;
  positionMs: number;
  replay?: { version: SavedRecording["version"]; startMs: number; endMs: number; speed: number; resume: boolean; full: boolean };
};

export type CreatorPlayback = {
  trackId: string;
  playing: boolean;
  read(): number;
  seek(ms: number): void;
  toggle(): void;
  returnToSpotify?(): void;
};

function creatorTrack(track: SpotifyTrack, duration: number): Track {
  return { id: track.id, uri: spotifySongUri(track.id), name: track.title, is_local: track.local,
    artists: track.artistLinks?.length ? track.artistLinks : track.artists ? [{ name: track.artists }] : [],
    album: { name: track.album, images: track.cover ? [{ url: track.cover }] : [] }, duration_ms: duration, spotify: track };
}

async function seedTimings(host: Host, lyrics: Lyrics, duration: number, trackId?: string) {
  if (!lyrics.synced || !needsWordSync(lyrics, duration)) return lyrics;
  const analysis = trackId ? await within(Promise.resolve().then(() => host.analysis(trackId)), 1500) : undefined;
  const ordered = { ...lyrics, lines: ttmlLinesInSourceOrder(lyrics.lines) };
  return displayLyrics(ordered, true, duration, analysis ? {
    track: analysis.track, segments: analysis.segments ?? [], beats: analysis.beats ?? [],
  } : undefined) ?? ordered;
}

// Compensate halfway for Retina scaling, keeping Spotify's own zoom adjustable.
function creatorScale(view: Window) {
  if (!IS_MAC || !view.devicePixelRatio) return 1;
  const fullCompensation = Math.max(0.5, Math.min(1, pageZoom(view) / view.devicePixelRatio));
  return (1 + fullCompensation) / 2;
}

type SurfaceProps = {
  host: Host; view: Window; settings: Settings; close: () => void; previewing: boolean; reviewing: boolean;
  capture: SpotifyCapture;
  renderSettings: RenderCreatorSettings;
  reviewEditor: ReviewEditor;
  onLocalPlayback(playback: CreatorPlayback | undefined): void; manageStoredData(trigger: HTMLElement | null): void;
  onSubmitted(feedback: SubmissionFeedback, closeEditor?: boolean): void;
};

export function CreatorSurface(props: SurfaceProps) {
  const [allowed, setAllowed] = useState(() => {
    const start = readAutomationStart();
    return start === "ask" ? undefined : start === "always";
  });
  return <>
    <CreatorSession {...props} allowed={allowed} />
    {allowed === undefined && !props.previewing &&
      <AutomationPrompt glass={props.settings.liquid_glass} choose={setAllowed} />}
  </>;
}

function AutomationPrompt({ glass, choose }: { glass: boolean; choose: (allowed: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [remember, setRemember] = useState(false);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const decide = (on: boolean) => {
    if (remember) saveAutomationStart(on ? "always" : "off");
    choose(on);
  };
  return <dialog ref={dialog} className={`dialog load-ttml creator-start${glass ? " liquid-glass" : ""}`}
    aria-labelledby="creator-start-title" aria-describedby="creator-start-copy"
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); choose(false); }}>
    <header className="load-ttml-head">
      <Wand2 size={19} aria-hidden="true" />
      <h2 id="creator-start-title">Run Auto fetch?</h2>
      <button className="icon-button" aria-label="Skip this time" onClick={() => choose(false)}><X size={19} /></button>
    </header>
    <div className="load-ttml-body">
      <p id="creator-start-copy"><strong>We recommend running Auto fetch.</strong> It can split syllables, detect tempo and look up sections and singers on Genius.
        It also sends draft lyrics to Lyssna for formatting checks and can apply fixes.</p>
      <p>Choose tasks in <strong>Creator Settings &gt; Automation</strong>. Lyrics still load if you skip.</p>
      <footer className="load-ttml-actions">
        <label><Toggle label="Remember my choice" checked={remember} onChange={setRemember} />Remember my choice</label>
        <button onClick={() => decide(false)}>{remember ? "Always skip" : "Skip this time"}</button>
        <button className="creator-start-run" onClick={() => decide(true)}>{remember ? "Always run" : "Run this session"}<small>Recommended</small></button>
      </footer>
    </div>
  </dialog>;
}

function CreatorSession({ host, view: owner, settings, close, reviewEditor, previewing, reviewing, onLocalPlayback, onSubmitted, manageStoredData, capture, renderSettings, allowed }: SurfaceProps & { allowed?: boolean }) {
  const waiting = allowed === undefined;
  const view = owner as Window & typeof globalThis;
  const editorScale = useDisplayScale(view, creatorScale);
  const { track, playing } = usePlayback(host);
  const duration = host.duration();
  const localIsrc = useLocalTrackIsrc(track, duration, host, !waiting);
  const current = useMemo(() => track ? creatorTrack(track, duration) : undefined, [track, duration]);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const [source, setSource] = useState<{ uri: string; lyrics?: Lyrics }>();
  const [prepared, setPrepared] = useState<{ source: NonNullable<typeof source>; lyrics: Lyrics }>();
  const [manualSong, setManualSong] = useState<string>();
  const automate = allowed || (!!current && manualSong === current.uri);
  const readEstimate = () => {
    try { return localStorage.getItem(automationKey("times")) !== "0"; }
    catch { return true; }
  };
  const [estimateTimes, setEstimateTimes] = useState(readEstimate);
  useEffect(() => {
    const refresh = () => setEstimateTimes(readEstimate());
    window.addEventListener(creatorPreferenceEvent, refresh);
    return () => window.removeEventListener(creatorPreferenceEvent, refresh);
  }, []);
  const seed = !estimateTimes || !automate || !source?.lyrics ? source : prepared?.source === source
    ? { uri: source.uri, lyrics: prepared.lyrics } : undefined;
  useEffect(() => { setManualSong(undefined); }, [current?.uri]);
  const [notice, setNotice] = useState<{ message: string; error: boolean }>();
  const [audio, setAudio] = useState<EditorAudio>();
  // Keep the editor hidden until the new source has been positioned.
  const [spotifyPreview, setSpotifyPreview] = useState(previewing);
  const [outOfRangeAudio, setOutOfRangeAudio] = useState<string>();
  const previewActive = useRef(previewing);
  useLayoutEffect(() => { previewActive.current = previewing; }, [previewing]);
  const [recorded, setRecorded] = useState<RecordingCoverage>();
  const [completeAudio, setCompleteAudio] = useState<{ uri: string; duration: number; recording: SavedRecording }>();
  const [spotifyOnly, setSpotifyOnly] = useState<string>();
  const captureState = useSyncExternalStore(capture.subscribe, capture.state);
  const recordingAudio = captureState.status !== "idle";
  const [deletingRecording, setDeletingRecording] = useState(false);
  const activeUri = useRef<string | undefined>(undefined);
  const [localPlaying, setLocalPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(host.volume);
  const audioElement = useRef<HTMLAudioElement>(null);
  const editorVolume = useRef<ReturnType<typeof createEditorAudioVolume>>(undefined);
  const initializedAudio = useRef<EditorAudio>(undefined);
  const positionListeners = useMemo(() => new Set<() => void>(), []);
  const watchPosition = useCallback((listener: () => void) => {
    positionListeners.add(listener);
    return () => { positionListeners.delete(listener); };
  }, [positionListeners]);
  const updatePosition = useCallback(() => positionListeners.forEach(listener => listener()), [positionListeners]);
  const returningToSpotify = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const openAudio = useCallback(() => picker.current?.click(), []);
  const audioLoad = useRef(0);
  const audioCacheGeneration = useRef(0);
  const clip = useRef<{
    uri: string; end: number; from: number; expires: number; started: boolean;
    local?: { element: HTMLAudioElement; rate: number };
  }>(undefined);
  const exactClip = useRef<{ uri: string; from: number; sound: EditorAudioClip; version: SavedRecording["version"] | undefined }>(undefined);
  const clipRequest = useRef(0);
  const clipContext = useRef<AudioContext>(undefined);
  const [auditioning, setAuditioning] = useState(false);
  const clearTransportClip = useCallback(() => {
    const local = clip.current?.local;
    clip.current = undefined;
    if (local) {
      local.element.playbackRate = local.rate;
      setAuditioning(false);
    }
  }, []);
  const isAuditioning = useCallback(() => !!current?.uri &&
    (exactClip.current?.uri === current.uri || clip.current?.uri === current.uri), [current?.uri]);
  const stopExactClip = useCallback(() => {
    clipRequest.current++;
    const active = exactClip.current;
    if (!active) return;
    exactClip.current = undefined;
    const at = active.from + active.sound.read();
    active.sound.stop();
    setAuditioning(false);
    return at;
  }, []);
  useLayoutEffect(() => {
    const switchingSource = previewing !== spotifyPreview;
    capture.blockRetries(switchingSource || (previewing && !reviewing) || auditioning || waiting);
    return () => capture.blockRetries(false);
  }, [capture, previewing, spotifyPreview, reviewing, auditioning, waiting]);
  const activeScrub = useRef<CreatorScrub>(undefined);
  const playbackClock = useMemo(createCreatorPlaybackClock, []);
  const edgeSeek = useRef(0);
  const spotifyCommand = useRef<{ sent: boolean; wanted: boolean; issued: boolean; timeout: number }>(undefined);
  const [spotifyIntent, setSpotifyIntent] = useState<boolean>();
  const loadedAudio = audio?.uri === current?.uri ? audio : undefined;
  const audioForSong = !spotifyPreview && loadedAudio?.url !== outOfRangeAudio ? loadedAudio : undefined;
  useLayoutEffect(() => {
    if (!audioForSong) return;
    capture.setLocalAudio(true);
    return () => capture.setLocalAudio(false);
  }, [capture, audioForSong]);
  const localTrackId = audioForSong ? current?.id : undefined;
  const transportPlaying = audioForSong ? localPlaying : spotifyIntent ?? playing;
  const isPlaying = auditioning || transportPlaying;
  const notify = useCallback((message: string, error = false) => setNotice({ message, error }), []);
  const clearSpotifyCommand = useCallback(() => {
    if (!spotifyCommand.current) return;
    view.clearTimeout(spotifyCommand.current.timeout);
    spotifyCommand.current = undefined;
    setSpotifyIntent(undefined);
  }, [view]);
  const here = useLocalDevice();
  useLayoutEffect(() => {
    if (!here) clearSpotifyCommand();
  }, [here, clearSpotifyCommand]);
  const requestSpotifyPlayback = useCallback((wanted: boolean) => {
    if (!playbackIsLocal()) return;
    const pending = spotifyCommand.current;
    if (pending?.wanted === wanted || (!pending && host.playing() === wanted)) return;
    const direct = host.immediateLocalPlayback();
    if (pending && (!direct || !pending.issued)) {
      // Toggle-only hosts need the previous state acknowledgement. Coalesce
      // inputs while an asynchronous device check is still outstanding.
      pending.wanted = wanted;
      setSpotifyIntent(wanted);
      return;
    }
    if (pending) view.clearTimeout(pending.timeout);
    const command = { sent: wanted, wanted, issued: false, timeout: view.setTimeout(clearSpotifyCommand, 1500) };
    spotifyCommand.current = command;
    const dispatch = () => {
      if (spotifyCommand.current !== command) return false;
      if (!direct && host.playing() === command.wanted) {
        clearSpotifyCommand();
        return false;
      }
      command.sent = command.wanted;
      command.issued = true;
      if (command.sent) playbackClock.noteResume(view.performance.now());
      logCreatorTiming(view, command.sent ? "resume-dispatch" : "pause-dispatch", {
        direct: !!direct, reversedPending: !!pending,
      });
      return true;
    };
    // Pause/resume are explicit, so a second press can reverse an in-flight
    // command even when Spotify still reports the old playing state.
    const result = direct && dispatch() ? direct(wanted) : host.toggleIf(dispatch);
    if (spotifyCommand.current === command) setSpotifyIntent(wanted);
    void result.catch(error => {
      if (spotifyCommand.current !== command) return;
      clearSpotifyCommand();
      notify(String(error), true);
    });
  }, [clearSpotifyCommand, host, notify, playbackClock, view]);
  const returnToSpotify = useCallback((unmounting = false) => {
    if (returningToSpotify.current) return;
    returningToSpotify.current = true;
    audioLoad.current++;
    const track = host.track();
    const uri = track ? spotifySongUri(track.id) : undefined;
    const preciseClip = !!uri && exactClip.current?.uri === uri;
    const playingClip = preciseClip || (!!uri && clip.current?.uri === uri);
    const clipPosition = stopExactClip();
    const element = audioElement.current;
    const activeAudio = element?.hasAttribute("data-editor-audio-active") ? element : undefined;
    const position = (preciseClip ? clipPosition : undefined) ?? (activeAudio
      ? (initializedAudio.current?.replay?.startMs ?? 0) + activeAudio.currentTime * 1000 : host.position());
    activeScrub.current?.finish(position);
    const resume = activeAudio ? !playingClip && !activeAudio.paused && !activeAudio.ended : undefined;
    activeAudio?.pause();
    clearTransportClip();
    if (!track || (activeAudio && activeAudio.dataset.trackUri !== uri)) return;

    if (activeAudio || preciseClip) {
      const duration = host.duration();
      const target = Math.round(Math.max(0, Math.min(position, duration > 0 ? duration - 1 : Infinity)));
      playbackClock.seek(uri, target, view.performance.now());
      capture.transportChanged();
      host.seek(target);
    }
    const wanted = playingClip ? false : resume;
    if (wanted === undefined) return;
    if (!unmounting) {
      if (activeAudio) setLocalPlaying(false);
      requestSpotifyPlayback(wanted);
      updatePosition();
      return;
    }
    const pending = spotifyCommand.current;
    const restore = () => {
      if (host.track()?.id !== track.id || host.playing() === wanted) return;
      void host.toggleIf(() => host.track()?.id === track.id && host.playing() !== wanted);
    };
    if (pending?.issued && host.playing() !== pending.sent) {
      if (pending.sent !== wanted) void waitForPlayer(host, () =>
        host.track()?.id !== track.id || host.playing() === pending.sent, 1500).then(restore);
    } else restore();
  }, [capture, clearTransportClip, host, playbackClock, requestSpotifyPlayback, stopExactClip, updatePosition, view]);
  // Read the active element before the playback watcher and audio element clean up.
  useLayoutEffect(() => () => returnToSpotify(true), [returnToSpotify]);
  useLayoutEffect(() => {
    const unwatch = host.watch(() => {
      const pending = spotifyCommand.current;
      if (pending) {
        if (host.track()?.id !== current?.id) clearSpotifyCommand();
        else if (host.playing() === pending.sent) {
          if (!pending.sent && diagnosticLoggingEnabled()) {
            logCreatorTiming(view, "pause-state", { rawMs: host.position(), paused: host.paused() });
          }
          clearSpotifyCommand();
          requestSpotifyPlayback(pending.wanted);
        }
      }
      updatePosition();
    });
    return () => { unwatch(); clearSpotifyCommand(); };
  }, [host, current?.id, clearSpotifyCommand, requestSpotifyPlayback, updatePosition, view]);
  useLayoutEffect(() => {
    const element = audioElement.current;
    if (!here || previewing || !localTrackId || !element) return;
    returningToSpotify.current = false;
    const keepSpotifyPaused = () => {
      if (returningToSpotify.current || host.track()?.id !== localTrackId) return;
      // Silence the local copy while Spotify acknowledges the pause. Check
      // again on local playback in case Spotify missed a playpause event.
      const playing = host.playing();
      if (element.muted !== playing) element.muted = playing;
      if (playing || spotifyCommand.current?.wanted) requestSpotifyPlayback(false);
    };
    const unwatch = host.watch(keepSpotifyPaused, true);
    element.addEventListener("play", keepSpotifyPaused);
    element.addEventListener("timeupdate", keepSpotifyPaused);
    keepSpotifyPaused();
    return () => {
      unwatch();
      element.removeEventListener("play", keepSpotifyPaused);
      element.removeEventListener("timeupdate", keepSpotifyPaused);
      element.muted = false;
    };
  }, [host, here, localTrackId, audioForSong, previewing, requestSpotifyPlayback]);
  const captured = capture.recordings;
  const saved = recorded?.uri === current?.uri ? recorded : undefined;
  const recordingUri = useRecordingKey(current?.uri);
  const fullRecording = completeAudio?.uri === current?.uri && completeAudio?.duration === duration ? completeAudio.recording : undefined;
  const playable = saved?.legacy ?? saved;
  const recordedPercent = recordingPercent(saved, duration, saved?.version !== 4 && !!fullRecording);

  useLayoutEffect(() => {
    activeUri.current = current?.uri;
    stopExactClip();
    audioLoad.current++;
    setCompleteAudio(undefined);
    setSpotifyOnly(undefined);
    setAudio((entry) => entry?.replay && entry.uri !== current?.uri ? undefined : entry);
    return () => { activeUri.current = undefined; void captured.flush(); };
  }, [captured, current?.uri, stopExactClip]);
  useEffect(() => () => { void clipContext.current?.close().catch(() => {}); }, []);
  useEffect(() => {
    const uri = current?.uri;
    if (!uri) return;
    let reading = true;
    setCompleteAudio(undefined);
    const generation = audioCacheGeneration.current;
    const onSaved = (event: Event) => {
      const summary = (event as CustomEvent<RecordingCoverage>).detail;
      if (summary.uri === uri) {
        reading = false;
        if (summary.version === 4 && summary.sealed) setCompleteAudio(undefined);
        setRecorded(summary);
      }
    };
    view.addEventListener(recordedAudioSaved, onSaved);
    void recordedCoverage(uri, true).then(summary => summary ?? recordedCoverage(uri)).then((summary) => {
      if (reading && generation === audioCacheGeneration.current) setRecorded(summary);
    }).catch(() => {});
    return () => { reading = false; view.removeEventListener(recordedAudioSaved, onSaved); };
  }, [current?.uri, recordingUri, view]);
  useEffect(() => {
    const uri = current?.uri;
    if (!uri || fullRecording || deletingRecording || !playable || (playable.version === 4 && !playable.sealed) || !couldBeComplete(playable.frames, duration, playable.sampleRate)) return;
    let live = true;
    const generation = audioCacheGeneration.current;
    void captured.read(uri, 0, duration, true).then((recording) => {
      if (live && recording && generation === audioCacheGeneration.current) setCompleteAudio({ uri, duration, recording });
    }).catch(() => { if (live) notify("Couldn’t open the saved recording.", true); });
    return () => { live = false; };
  }, [captured, current?.uri, deletingRecording, duration, fullRecording, notify, playable?.frames, playable?.sampleRate, playable?.version, playable?.sealed]);

  // This surface stays mounted until the draft preview closes, if one opens.
  useCreatorPlaybackTransitions(host, { audioCrossfade: true, autoMix: !previewing && !waiting });

  const sourceKey = enabledSources(settings).join(",");
  const appleSyncPreference = settings.lyrics_apple_sync_preference;
  const allowLrcRedAi = settings.lrcred_allow_ai_syncs;
  useEffect(() => {
    if (!track) { setSource(undefined); return; }
    let generation = 0;
    async function load(event?: Event) {
      if (!track || (event instanceof CustomEvent && Array.isArray(event.detail) && !event.detail.includes(track.id))) return;
      const request = ++generation;
      const sources = sourceKey ? sourceKey.split(",") as LyricSource[] : [];
      const lyrics = await currentCreatorLyrics(host, track, duration, sources, appleSyncPreference, allowLrcRedAi).catch(() => undefined);
      if (request !== generation) return;
      setSource({ uri: spotifySongUri(track.id), lyrics });
    }
    setSource(undefined);
    const reload = (event: Event) => { void load(event); };
    window.addEventListener(lyricsChanged, reload);
    window.addEventListener(lyssnaInstallReady, reload);
    void load();
    return () => {
      generation++;
      window.removeEventListener(lyricsChanged, reload);
      window.removeEventListener(lyssnaInstallReady, reload);
    };
  }, [track, duration, sourceKey, appleSyncPreference, allowLrcRedAi, host]);

  useEffect(() => {
    const lyrics = source?.lyrics;
    if (!estimateTimes || !automate || !source || !lyrics || source.uri !== current?.uri) return;
    let cancelled = false;
    void seedTimings(host, lyrics, duration, current.id).catch(() => lyrics).then(result => {
      if (!cancelled) setPrepared({ source, lyrics: result });
    });
    return () => { cancelled = true; };
  }, [estimateTimes, automate, source, current?.uri, current?.id, host, duration]);

  useLayoutEffect(() => {
    const element = audioElement.current;
    if (!loadedAudio || !element) return;
    const control = createEditorAudioVolume(element, view);
    editorVolume.current = control;
    return () => { editorVolume.current = undefined; control.dispose(); };
  }, [loadedAudio, view]);
  const boostDb = loadedAudio?.buffer ? importedAudioBoostDb : loadedAudio?.replay ? settings.saved_audio_gain_db : 0;
  const recordingGain = loadedAudio?.replay && usesMeasuredSpotifyVolume(view)
    ? loadedAudio.replay.version === 4 ? 1 : legacyRecordingGain : undefined;
  const clipLevel = useCallback((level: number, version: SavedRecording["version"] | undefined) => {
    // Exact clips bypass the editor transport's limiter.
    if (version && usesMeasuredSpotifyVolume(view)) return Math.min(1, spotifyVolumeGain(level) / (version === 4 ? 1 : legacyRecordingGain));
    const boost = version ? settings.saved_audio_gain_db : importedAudioBoostDb;
    return Math.min(1, level * 10 ** (boost * Math.max(0, 2 * level - 1) / 20));
  }, [settings.saved_audio_gain_db, view]);
  const applyLocalVolume = useCallback((element: HTMLAudioElement, level: number) => {
    const amplitude = recordingGain ? spotifyVolumeGain(level) / recordingGain
      : level * 10 ** (boostDb * Math.max(0, 2 * level - 1) / 20);
    if (editorVolume.current) editorVolume.current.setLevel(amplitude);
    else element.volume = Math.min(amplitude, 1);
  }, [boostDb, recordingGain]);
  useLayoutEffect(() => {
    const element = audioElement.current;
    if (!audioForSong || !element) return host.watchControls(() => setVolume(host.volume()));
    return host.watchVolume((level) => {
      applyLocalVolume(element, level);
      setVolume(level);
    });
  }, [applyLocalVolume, audioForSong, host]);
  useLayoutEffect(() => {
    const active = exactClip.current;
    if (active) active.sound.setLevel(clipLevel(volume, active.version));
  }, [clipLevel, volume]);
  useLayoutEffect(() => {
    if (recordingAudio && exactClip.current) {
      stopExactClip();
      updatePosition();
    }
  }, [recordingAudio, stopExactClip, updatePosition]);
  useEffect(() => {
    if (!notice) return;
    const timer = view.setTimeout(() => setNotice(undefined), 5000);
    return () => view.clearTimeout(timer);
  }, [notice, view]);
  useEffect(() => {
    if (!audio) return;
    return () => URL.revokeObjectURL(audio.url);
  }, [audio]);
  useLayoutEffect(() => {
    clearTransportClip();
    stopExactClip();
    if (!loadedAudio || !audioElement.current) return;
    const element = audioElement.current;
    const replay = loadedAudio.replay;
    initializedAudio.current = loadedAudio;
    playbackClock.seek(loadedAudio.url, loadedAudio.positionMs, view.performance.now());
    element.currentTime = (loadedAudio.positionMs - (replay?.startMs ?? 0)) / 1000;
    element.playbackRate = replay?.speed ?? 1;
    element.preservesPitch = true;
    setLocalPlaying(false);
    setRate(element.playbackRate);
    if (replay?.resume && !previewActive.current) void element.play().catch((error) => {
      if (audioElement.current === element && error.name !== "AbortError") notify("Couldn’t start the captured replay.", true);
    });
    updatePosition();
    return () => { initializedAudio.current = undefined; element.pause(); };
  }, [clearTransportClip, loadedAudio, notify, playbackClock, stopExactClip, updatePosition, view]);
  useLayoutEffect(() => {
    if (!auditioning || audioForSong) return;
    const cancel = () => {
      if (host.playing()) { stopExactClip(); updatePosition(); }
    };
    cancel();
    return host.watch(cancel);
  }, [audioForSong, auditioning, host, stopExactClip, updatePosition]);

  const lastSample = useRef<{ uri: string; paused: boolean; position: number; now: number }>(undefined);
  const read: CreatorEnvironmentValue["read"] = useCallback((at, timing, purpose) => {
    if (purpose === "tap") capture.deferRetries();
    const now = view.performance.now();
    const audition = exactClip.current;
    if (audition && audition.uri === current?.uri) {
      const position = audition.from + audition.sound.read((at ?? now) - now);
      if (timing) Object.assign(timing, { source: "audition", playbackRate: 1, mediaAtEventMs: position,
        mediaSampleMs: audition.from + audition.sound.read(), seekRevision: playbackClock.seekRevision() });
      return position;
    }
    const element = audioForSong && initializedAudio.current === audioForSong && audioElement.current;
    const replay = audioForSong?.replay;
    const paused = !audioForSong && host.paused();
    const rate = !element && !paused && host.playing() && spotifyCommand.current?.wanted !== false ? 1 : 0;
    const spotifyPosition = audioForSong?.positionMs ?? host.position();
    const frame = !audioForSong && !view.document.hidden ? view.document.timeline.currentTime : null;
    const marker = element ? playbackClock.readMedia(element, replay?.startMs ?? 0, now, at)
      : playbackClock.read(audioForSong?.url ?? current?.uri, spotifyPosition, now, rate, paused, at,
        audioForSong ? undefined : spotifyCommand.current?.wanted === false ? "pausing" : "spotify",
        typeof frame === "number" ? frame : undefined);
    // Visual holds and resume corrections must not shift a user's timing key.
    const visualCorrection = playbackClock.holdingLatePause() || (rate && playbackClock.smoothingResume());
    const position = purpose === "tap" && visualCorrection && Number.isFinite(spotifyPosition)
      ? spotifyPosition + ((at ?? now) - now) * rate : marker;
    if (!audioForSong && current && diagnosticLoggingEnabled() && at === undefined) {
      const previous = lastSample.current;
      if (previous?.uri === current.uri && previous.paused !== paused) {
        logCreatorTiming(view, paused ? "pause-clock" : "resume-clock", {
          rawMs: spotifyPosition, positionMs: position, previousMs: previous.position,
          heldLatePause: playbackClock.holdingLatePause(),
          focused: view.document.hasFocus(), visible: !view.document.hidden,
          elapsedMs: now - previous.now, seekRevision: playbackClock.seekRevision(),
        });
      }
      lastSample.current = { uri: current.uri, paused, position, now };
    }
    if (timing) Object.assign(timing, { source: element ? replay ? "recording" : "imported" : "spotify",
      playbackRate: element ? element.playbackRate : rate, mediaAtEventMs: position,
      mediaSampleMs: element ? element.currentTime * 1000 + (replay?.startMs ?? 0) : spotifyPosition,
      seekRevision: playbackClock.seekRevision(), paused: element ? element.paused : paused, seeking: element ? element.seeking : false });
    return Math.max(replay?.startMs ?? 0, Math.min(position, replay?.endMs ?? (duration || Infinity)));
  }, [audioForSong, capture, current?.uri, duration, host, playbackClock, view]);

  // Spotify can consume Space before the editor receives keydown. Its action
  // arrives before the paused state, while getProgress() is still advancing.
  useLayoutEffect(() => {
    if (!current || audioForSong || previewing || waiting) return;
    const observe = (pause: boolean) => {
      if (!pause) {
        playbackClock.noteResume(view.performance.now());
        logCreatorTiming(view, "resume-native", { seekRevision: playbackClock.seekRevision() });
        return playbackClock.cancelNativePause();
      }
      if (spotifyCommand.current || isAuditioning() || !host.playing() || host.track()?.id !== current.id) return;
      const position = read();
      // A rejected native pause must not leave the editor frozen.
      playbackClock.holdPause(current.uri, position, view.performance.now() + 800);
      logCreatorTiming(view, "pause-native", { positionMs: position });
      updatePosition();
    };
    const unwatch = host.watchPauseIntent(observe);
    // Observe hardware keys without consuming them or toggling Spotify twice.
    const mediaKey = (event: KeyboardEvent) => {
      if (event.repeat || event.defaultPrevented || !playbackIsLocal()) return;
      if (event.key === "MediaPlayPause" || event.code === "MediaPlayPause") observe(host.playing());
      else if (event.key === "MediaPause") observe(true);
      else if (event.key === "MediaPlay") observe(false);
    };
    view.addEventListener("keydown", mediaKey, true);
    return () => {
      view.removeEventListener("keydown", mediaKey, true);
      unwatch();
      playbackClock.cancelNativePause();
    };
  }, [audioForSong, current, host, isAuditioning, playbackClock, previewing, read, updatePosition, view, waiting]);

  const seekSpotify = useCallback((position: number) => {
    playbackClock.seek(current?.uri, position, view.performance.now());
    const seekRevision = playbackClock.seekRevision();
    logCreatorTiming(view, "seek-request", { positionMs: position, seekRevision, paused: host.paused() });
    capture.transportChanged(position);
    void host.seek(position, () => {
      if (seekRevision !== playbackClock.seekRevision() || !current || host.track()?.id !== current.id) return false;
      logCreatorTiming(view, "seek-dispatch", { positionMs: position, seekRevision });
      return true;
    });
    updatePosition();
  }, [capture, current, host, playbackClock, updatePosition, view]);

  const seekTransport = useCallback((positionMs: number) => {
    const element = audioForSong && audioElement.current;
    const replay = audioForSong?.replay;
    const start = replay?.startMs ?? 0;
    const end = replay?.endMs ?? (element && Number.isFinite(element.duration) ? element.duration * 1000 : host.duration());
    const position = Math.max(start, Math.min(end, positionMs));
    if (audioForSong && element) {
      playbackClock.seek(audioForSong.url, position, view.performance.now());
      element.currentTime = (position - start) / 1000;
      updatePosition();
    } else seekSpotify(position);
  }, [audioForSong, host, playbackClock, seekSpotify, updatePosition, view]);

  const parkAudition = useCallback((position: number) => {
    const replay = audioForSong?.replay;
    if (audioForSong && replay && (position < replay.startMs || position > replay.endMs)) {
      setOutOfRangeAudio(audioForSong.url);
      seekSpotify(position);
      return true;
    }
    seekTransport(position);
    return false;
  }, [audioForSong, seekSpotify, seekTransport]);

  useLayoutEffect(() => {
    if (previewing === spotifyPreview) return;
    const element = audioElement.current;
    const sameSong = !!current && host.track()?.id === current.id;
    if (previewing) {
      returnToSpotify();
    } else {
      returningToSpotify.current = false;
      if (loadedAudio && element && sameSong) {
        const position = read();
        const start = loadedAudio.replay?.startMs ?? 0;
        const end = loadedAudio.replay?.endMs ?? (loadedAudio.buffer ? loadedAudio.buffer.duration * 1000 : duration);
        if (position >= start && position < end) {
          const resume = spotifyCommand.current?.wanted ?? host.playing();
          playbackClock.seek(loadedAudio.url, position, view.performance.now());
          element.currentTime = (position - start) / 1000;
          requestSpotifyPlayback(false);
          if (resume) {
            editorVolume.current?.resume();
            void element.play().catch((error) => {
              if (audioElement.current === element && error.name !== "AbortError") notify("Couldn't resume editor audio.", true);
            });
          }
          setLocalPlaying(!element.paused);
          setOutOfRangeAudio(undefined);
        } else setOutOfRangeAudio(loadedAudio.url);
      }
    }
    setSpotifyPreview(previewing);
  }, [previewing, spotifyPreview, loadedAudio, current, duration, host, notify, playbackClock,
    read, requestSpotifyPlayback, returnToSpotify, view]);

  const player = useCallback((request: PlayerRequest, pauseAt?: number) => {
    if (request.command !== "volume") {
      edgeSeek.current++;
      clearTransportClip();
    }
    const auditionAt = request.command !== "volume" ? stopExactClip() : undefined;
    const returning = auditionAt !== undefined && request.command !== "seek" && request.command !== "playFrom" &&
      (request.command !== "play" || !request.uri || request.uri === current?.uri) && parkAudition(auditionAt);
    let element = !returning && audioForSong && audioElement.current;
    switch (request.command) {
      case "playFrom":
      case "play": {
        if (request.command === "playFrom") {
          if (!Number.isFinite(request.positionMs) || !current || current.id !== host.track()?.id) break;
          const duration = host.duration();
          const position = Math.round(Math.max(0, Math.min(request.positionMs, duration > 0 ? duration - 1 : Infinity)));
          if (element && audioForSong) {
            const start = audioForSong.replay?.startMs ?? 0;
            const end = audioForSong.replay?.endMs ?? (audioForSong.buffer?.duration ?? element.duration) * 1000;
            if (position < start || position >= end) {
              returningToSpotify.current = true;
              element.pause();
              setLocalPlaying(false);
              setOutOfRangeAudio(audioForSong.url);
              element = undefined;
            }
          }
          // Only a bounded word preview borrows the transport at 1x.
          // Ordinary spectrogram playback keeps the editor's chosen speed.
          if (request.clipEndMs !== undefined) {
            const end = request.clipEndMs;
            const local = element ? { element, rate: element.playbackRate } : undefined;
            clip.current = { uri: current.uri, from: position, end, local, started: false, expires: Date.now() + 4_000 + (end - position) };
            if (local) {
              local.element.playbackRate = 1;
              setAuditioning(true);
            }
          }
          if (element) seekTransport(position);
          else seekSpotify(position);
        }
        if (request.command === "play" && request.uri && request.uri !== current?.uri) {
          clearSpotifyCommand();
          element && element.pause();
          void host.playTrack(request.uri).catch((why) => notify(String(why), true));
        } else if (element && audioForSong) {
          const activeElement = element;
          const activeClip = clip.current;
          editorVolume.current?.resume();
          if (activeElement.ended || activeElement.currentTime >= activeElement.duration) {
            playbackClock.seek(audioForSong.url, audioForSong.replay?.startMs ?? 0, view.performance.now());
            activeElement.currentTime = 0;
          }
          void activeElement.play().catch((why) => {
            if (activeClip && clip.current === activeClip) clearTransportClip();
            if (audioElement.current !== activeElement || why.name === "AbortError") return;
            setLocalPlaying(!activeElement.paused);
            notify(String(why), true);
          });
          setLocalPlaying(!activeElement.paused);
        } else requestSpotifyPlayback(true);
        updatePosition();
        break;
      }
      case "pause": {
        const position = read(pauseAt);
        if (element) {
          element.pause();
          setLocalPlaying(false);
        } else {
          if (pauseAt !== undefined && current && !audioForSong && auditionAt === undefined && host.playing() && playbackIsLocal()) {
            playbackClock.holdPause(current.uri, position);
          }
          requestSpotifyPlayback(false);
        }
        updatePosition();
        break;
      }
      case "seek": {
        if (!Number.isFinite(request.positionMs)) break;
        seekTransport(request.positionMs);
        break;
      }
      case "volume": {
        const volume = host.lockedVolume() ?? request.volume / 100;
        if (element) applyLocalVolume(element, volume);
        host.setVolume(volume);
        setVolume(volume);
      }
    }
  }, [applyLocalVolume, audioForSong, clearSpotifyCommand, clearTransportClip, current?.id, current?.uri, host, notify, parkAudition, playbackClock, read,
    requestSpotifyPlayback, seekSpotify, seekTransport, stopExactClip, updatePosition, view]);

  const seekSongEdge = useCallback((edge: "start" | "end") => {
    if (!current || host.track()?.id !== current.id || host.repeat() !== "track" || host.djNarrating()) return false;
    stopExactClip();
    const end = edge === "end";
    if (end && duration <= 0) return false;
    const position = end ? Math.max(0, Math.round(duration) - 1) : 0;
    const element = audioForSong && audioElement.current;
    const replay = audioForSong?.replay;
    const audioEnd = replay?.endMs ?? (element && Number.isFinite(element.duration) ? element.duration * 1000 : duration);
    if (element && position >= (replay?.startMs ?? 0) && position < audioEnd) {
      if (end) player({ command: "pause" });
      player({ command: "seek", positionMs: position });
      return true;
    }

    const request = ++edgeSeek.current;
    const resume = !!element && !element.paused && !element.ended;
    if (element) {
      // A partial recording may not reach the song boundary.
      returningToSpotify.current = true;
      element.pause();
      setLocalPlaying(false);
      setOutOfRangeAudio(audioForSong.url);
    }
    clearTransportClip();
    if (end) {
      const paused = () => !host.playing() && spotifyCommand.current?.sent !== true;
      requestSpotifyPlayback(false);
      if (paused()) seekSpotify(position);
      else void waitForPlayer(host, paused, 1500).then(ready => {
        if (ready && request === edgeSeek.current && !previewActive.current && activeUri.current === current.uri &&
          host.track()?.id === current.id && host.repeat() === "track") seekSpotify(position);
      });
    } else {
      seekSpotify(position);
      if (resume) requestSpotifyPlayback(true);
    }
    return true;
  }, [audioForSong, clearTransportClip, current, duration, host, player, requestSpotifyPlayback, seekSpotify, stopExactClip]);
  const playbar = useCreatorPlaybar(view, !!current && !previewing, settings.reduce_motion, seekSongEdge);

  const togglePlayback = useCallback((inputTime?: number) => {
    const element = audioForSong && audioElement.current;
    const active = exactClip.current || (element ? !element.paused : spotifyCommand.current?.wanted ?? host.playing());
    if (!active) {
      logCreatorTiming(view, "resume-input", { seekRevision: playbackClock.seekRevision() });
      return player({ command: "play" });
    }
    const now = view.performance.now();
    const at = inputTime && inputTime <= now && now - inputTime < 250 ? inputTime : now;
    if (diagnosticLoggingEnabled()) logCreatorTiming(view, "pause-input", {
      source: exactClip.current ? "audition" : element ? "local" : "spotify",
      handlerDelayMs: inputTime === undefined ? undefined : now - inputTime,
      rawMs: element ? element.currentTime * 1000 + (audioForSong?.replay?.startMs ?? 0) : host.position(),
    });
    player({ command: "pause" }, at);
  }, [audioForSong, host, playbackClock, player, view]);
  const toggle = useCallback(() => togglePlayback(), [togglePlayback]);
  const spacePlayback = useRef(togglePlayback);
  useLayoutEffect(() => { spacePlayback.current = togglePlayback; }, [togglePlayback]);

  useLayoutEffect(() => {
    if (previewing || waiting) return;
    let spaceDown = false;
    function onSpace(event: KeyboardEvent) {
      if (event.code !== "Space" && event.key !== " ") return;
      const keydown = event.type === "keydown";
      const target = event.composedPath()[0];
      if (creatorSongEdge(view, target)) return;
      if (target instanceof view.Element && target.closest(".ttml-beat-menu, .ttml-calibration")) return;
      const typing = target instanceof view.HTMLElement && (target.isContentEditable || !!target.closest(
        "textarea, input:is(:not([type]), [type='text'], [type='search'], [type='number'], [type='password'], [type='email'], [type='url'], [type='tel'])",
      ));
      // Spotify can consume keydown before Creator sees it. A lone keyup can still control local audio.
      const toggleNow = keydown ? !event.repeat : !spaceDown && !!audioForSong;
      spaceDown = keydown;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;

      event.stopImmediatePropagation();
      if (typing) return;
      event.preventDefault();
      if (toggleNow) spacePlayback.current(event.timeStamp);
    }

    const resetSpace = () => { spaceDown = false; };
    view.addEventListener("keydown", onSpace, true);
    view.addEventListener("keyup", onSpace, true);
    view.addEventListener("blur", resetSpace);
    return () => {
      view.removeEventListener("keydown", onSpace, true);
      view.removeEventListener("keyup", onSpace, true);
      view.removeEventListener("blur", resetSpace);
    };
  }, [audioForSong, previewing, waiting, view]);

  const playClip = useCallback(async (uri: string, from: number, end: number) => {
    if (uri !== current?.uri || end <= from) return;
    const fallback = () => {
      const replay = audioForSong?.replay;
      const first = replay ? Math.max(from, replay.startMs) : from;
      const last = replay ? Math.min(end, replay.endMs) : end;
      if (last <= first) { notify("That timing is outside the captured section.", true); return; }
      player({ command: "playFrom", positionMs: first, clipEndMs: last });
    };
    const imported = audioForSong?.buffer;
    if ((!imported && (!saved?.frames || deletingRecording)) || capture.state().status !== "idle") { fallback(); return; }

    player({ command: "pause" });
    player({ command: "seek", positionMs: from });
    const request = ++clipRequest.current;
    const stillCurrent = () => request === clipRequest.current && activeUri.current === uri && !previewActive.current &&
      capture.state().status === "idle";
    try {
      const context = clipContext.current ??= new view.AudioContext();
      if (context.state !== "running") await context.resume();
      if (!stillCurrent()) return;
      const clip = imported ? undefined : await readRecordedClip(context, uri, from, end, stillCurrent);
      const buffer = imported ?? clip?.buffer;
      if (!stillCurrent()) return;
      if (!buffer) { fallback(); return; }
      if (!audioForSong && host.playing() && !await waitForPlayer(host, () => !host.playing() || !stillCurrent(), 650)) {
        if (stillCurrent()) fallback();
        return;
      }
      const sound = await scheduleEditorAudioClip(context, {
        buffer, offsetMs: imported ? from : 0, durationMs: imported ? end - from : buffer.duration * 1000, rate: 1,
        level: clipLevel(host.volume(), clip?.version), current: stillCurrent,
        onEnd: () => {
          exactClip.current = undefined;
          setAuditioning(false);
          parkAudition(end);
        },
      });
      if (!stillCurrent()) { sound?.stop(); return; }
      if (!sound) { fallback(); return; }
      exactClip.current = { uri, from, sound, version: clip?.version };
      setAuditioning(true);
      updatePosition();
    } catch {
      if (stillCurrent()) fallback();
    }
  }, [audioForSong, capture, clipLevel, current?.uri, deletingRecording, host, notify, parkAudition, player, saved?.frames,
    updatePosition, view]);

  const beginScrub = useCallback((uri: string): CreatorScrub | undefined => {
    if (uri !== current?.uri || host.track()?.id !== current.id) return;
    activeScrub.current?.finish();
    const element = audioForSong && audioElement.current;
    const from = read();
    stopExactClip();
    const wasPlaying = element ? !element.paused : spotifyCommand.current?.wanted ?? host.playing();
    const start = audioForSong?.replay?.startMs ?? 0;
    const end = audioForSong?.replay?.endMs ??
      (element && Number.isFinite(element.duration) ? Math.min(duration, element.duration * 1000) : duration);
    // Leave enough time between seeks for Spotify to deliver audible audio.
    const interval = element ? 85 : 200;
    const previewLength = element ? 280 : 450;
    let lastPreview = -Infinity;
    let position = from;
    let auditioning = wasPlaying;
    let seekTimer: number | undefined;
    let pauseTimer: number | undefined;
    const stillCurrent = () => {
      const active = audioElement.current;
      return host.track()?.id === current.id &&
        (active?.hasAttribute("data-editor-audio-active") ? active : undefined) === (element ?? undefined);
    };
    const pause = () => {
      if (auditioning && stillCurrent()) player({ command: "pause" });
      auditioning = false;
    };
    const seek = (ms: number) => player({ command: "seek", positionMs: Math.round(ms) });
    function audition() {
      seekTimer = undefined;
      if (activeScrub.current !== session || !stillCurrent()) return;
      const firstPreview = lastPreview === -Infinity;
      lastPreview = view.performance.now();
      view.clearTimeout(pauseTimer);
      const remaining = (end - position) / (element?.playbackRate ?? 1);
      if (position < start || remaining <= 45) { pause(); return; }
      if (firstPreview || !auditioning || Math.abs(read() - position) > interval / 2) seek(position);
      if (!auditioning) player({ command: "play" });
      auditioning = true;
      pauseTimer = view.setTimeout(pause, Math.min(previewLength, remaining - 30));
    }
    const session: CreatorScrub = {
      preview(ms) {
        if (activeScrub.current !== session) return;
        position = ms;
        if (seekTimer !== undefined) return;
        const wait = interval - (view.performance.now() - lastPreview);
        if (wait <= 0) audition();
        else seekTimer = view.setTimeout(audition, wait);
      },
      finish(ms = from) {
        if (activeScrub.current !== session) return;
        activeScrub.current = undefined;
        view.clearTimeout(seekTimer);
        view.clearTimeout(pauseTimer);
        if (!stillCurrent()) return;
        if (!wasPlaying) pause();
        seek(Math.min(Math.max(start, end - 1), Math.max(start, ms)));
        if (wasPlaying && !auditioning) player({ command: "play" });
      },
    };
    activeScrub.current = session;
    return session;
  }, [audioForSong, current?.id, current?.uri, duration, host, player, read, stopExactClip, view]);

  useEffect(() => {
    if (previewing) return;
    const timer = view.setInterval(() => {
      const active = clip.current;
      if (!active) return;
      if (active.uri !== current?.uri) { clearTransportClip(); return; }
      const position = read();
      if (position >= active.from - 50 && position < active.end) active.started = true;
      if ((active.started && position >= active.end) || Date.now() >= active.expires) {
        player({ command: "pause" });
        if (active.started) player({ command: "seek", positionMs: active.end });
      }
    }, 20);
    return () => view.clearInterval(timer);
  }, [clearTransportClip, current?.uri, player, previewing, read, view]);
  const releaseAudio = useCallback(() => {
    setSpotifyOnly(current?.uri);
    returnToSpotify();
    setAudio(undefined);
  }, [current?.uri, returnToSpotify]);
  const playback = useMemo<CreatorPlayback | undefined>(() => current && (audioForSong || spotifyPreview || auditioning) ? {
    trackId: current.id, playing: isPlaying, read, toggle, returnToSpotify: audioForSong?.replay ? releaseAudio : undefined,
    seek: (positionMs) => player({ command: "seek", positionMs }),
  } : undefined, [audioForSong, auditioning, current?.id, isPlaying, player, read, toggle, releaseAudio, spotifyPreview]);
  useLayoutEffect(() => {
    if (!playback) return;
    onLocalPlayback(playback);
    return () => onLocalPlayback(undefined);
  }, [playback, onLocalPlayback]);

  const setSpeed = useCallback(async (speed: number) => {
    if (!audioElement.current || !audioForSong || initializedAudio.current !== audioForSong) return;
    if (exactClip.current || clip.current) player({ command: "pause" });
    audioElement.current.playbackRate = speed;
    setRate(speed);
  }, [audioForSong, player]);

  const activateRecording = useCallback((uri: string, replay: SavedRecording, speed: number, resume: boolean, position: number) => {
    capture.transportChanged();
    clearTransportClip();
    const { blob, startMs, endMs, full } = replay;
    const positionMs = full ? Math.max(0, Math.min(position, endMs)) : position >= startMs && position < endMs - 500 ? position : startMs;
    setAudio({ uri, url: URL.createObjectURL(blob), positionMs, replay: { version: replay.version, startMs, endMs, speed, resume, full } });
  }, [capture, clearTransportClip]);

  useEffect(() => {
    const uri = current?.uri;
    if (waiting || (recordingAudio && !(saved?.version === 4 && saved.sealed)) || previewing || spotifyPreview || !uri || !fullRecording || spotifyOnly === uri || loadedAudio || deletingRecording ||
      activeUri.current !== uri || current.id !== host.track()?.id) return;
    const position = read();
    const resume = host.playing() && position < fullRecording.endMs - 100;
    activateRecording(uri, fullRecording, 1, resume, position);
  }, [activateRecording, waiting, loadedAudio, recordingAudio, saved?.version, saved?.sealed, current?.uri, deletingRecording, fullRecording, host, previewing, read, spotifyOnly, spotifyPreview]);

  async function replayCaptured(speed: number) {
    if (previewActive.current || !current || current.id !== host.track()?.id) return;
    const generation = ++audioLoad.current;
    const position = read();
    let replay: Awaited<ReturnType<typeof captured.read>>;
    try { replay = await captured.read(current.uri, position, duration); }
    catch {
      if (generation === audioLoad.current && activeUri.current === current.uri) notify("Couldn’t open the saved recording.", true);
      return;
    }
    if (previewActive.current || generation !== audioLoad.current || activeUri.current !== current.uri || current.id !== host.track()?.id) return;
    if (!replay) { notify("Share Spotify audio and play the section first.", true); return; }
    activateRecording(current.uri, replay, speed, true, read());
  }

  async function removeRecording() {
    if (!current || deletingRecording) return;
    const uri = current.uri;
    audioLoad.current++;
    stopExactClip();
    setDeletingRecording(true);
    if (loadedAudio?.replay) releaseAudio();
    try {
      await captured.remove(uri);
      if (activeUri.current === uri) {
        setCompleteAudio(undefined);
        setRecorded(undefined);
      }
    } catch {
      if (activeUri.current === uri) notify("Couldn’t delete the saved recording.", true);
    } finally {
      setDeletingRecording(false);
    }
  }

  async function exportAudio(format: RecordingFormat) {
    if (!track || !current || !recordingExportEnabled()) return;
    const recording = fullRecording ?? await captured.read(current.uri, read(), duration);
    if (!recording) throw new Error("There’s no saved section to export.");
    const writers = seed?.uri === current.uri ? seed.lyrics?.songwriters : undefined;
    await exportSection(host, track, recording, format, writers);
  }

  const waveform = useCallback((uri: string, buckets: number) => creatorWaveform(host, uri, buckets,
    audio?.uri === uri ? audio.buffer : undefined), [host, audio]);
  const spectrogram = useCallback(async (uri: string, from: number, to: number, columns: number, rows: number, signal: AbortSignal, voice?: boolean) => {
    if (audio?.uri === uri && audio.buffer) return creatorSpectrum(audio.buffer, from, to, columns, rows, signal, voice);
    return creatorPitchSpectrum(host, uri, from, to, columns, signal);
  }, [host, audio]);
  const findTempos = useCallback(async (uri: string, duration: number, hint: TapFit | undefined, signal: AbortSignal) => {
    const trackId = hint ? undefined : spotifySongKey(uri);
    const spotify = trackId ? Promise.resolve().then(() => host.analysis(trackId)).catch(() => undefined) : undefined;
    const result = await findCreatorTempos(uri, duration, audio?.uri === uri ? audio.buffer : undefined, hint, signal);
    if (hint || !result.candidates.length) return result;
    const metadata = await within(spotify, 1500);
    signal.throwIfAborted();
    const candidates = resolveTempoCandidates(result.candidates, readSpotifyBeat(metadata?.track?.tempo, metadata?.beats));
    return { ...result, candidates };
  }, [audio, host]);

  async function pickAudio(file: File) {
    if (previewActive.current || !current) return;
    const generation = ++audioLoad.current;
    try {
      const context = new view.AudioContext();
      let buffer: AudioBuffer;
      try { buffer = await context.decodeAudioData(await file.arrayBuffer()); }
      finally { void context.close().catch(() => {}); }
      if (generation !== audioLoad.current) return;
      const positionMs = Math.max(0, Math.min(read(), buffer.duration * 1000));
      setAudio({ uri: current.uri, url: URL.createObjectURL(file), name: file.name, buffer, positionMs });
    } catch {
      if (generation === audioLoad.current) notify("Couldn’t decode this audio file.", true);
    }
  }

  useLayoutEffect(() => {
    const cleared = (event: Event) => {
      const uri = (event as CustomEvent<string | undefined>).detail;
      if (uri && uri !== activeUri.current) return;
      audioCacheGeneration.current++;
      audioLoad.current++;
      stopExactClip();
      setCompleteAudio(undefined);
      setRecorded(undefined);
      if (loadedAudio?.replay) {
        returnToSpotify();
        setAudio(undefined);
      }
      setSpotifyOnly(undefined);
    };
    window.addEventListener(savedAudioCleared, cleared);
    return () => window.removeEventListener(savedAudioCleared, cleared);
  }, [loadedAudio, returnToSpotify, stopExactClip]);

  const state: CreatorState = {
    settings: {
      lyric_offset_ms: settings.lyric_offset_ms + (track ? settings.lyric_song_offsets[track.id] ?? 0 : 0),
      reduce_motion: settings.reduce_motion,
      liquid_glass: settings.liquid_glass,
      romaji_as_written: settings.romaji_as_written,
    },
    playback: { item: current, is_playing: isPlaying, volume: volume * 100 },
    playback_rate: audioForSong ? rate : 1, speedEnabled: !!audioForSong,
    lyrics: seed?.uri === current?.uri ? seed?.lyrics : undefined, lyrics_uri: seed?.uri,
    lyrics_pending: !!current && seed?.uri !== current.uri,
  };

  return <div className={`lyssna-creator-surface${settings.reduce_motion ? " reduce-motion" : ""}`} ref={setRoot}>
    <style>{`${css}\n${submitCss}\n${meterCss}`}</style>
    <input type="file" ref={picker} hidden accept="audio/*,.wav,.flac,.mp3,.m4a,.ogg,.opus" onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void pickAudio(file);
    }} />
    {audioForSong?.name && <div className="lyssna-creator-tools">
      <button type="button" onClick={releaseAudio} title="Return to Spotify playback">
        {audioForSong.name} <X size={13} aria-hidden="true" />
      </button>
    </div>}
    {loadedAudio && <audio key={loadedAudio.url} ref={audioElement} src={loadedAudio.url} data-track-uri={loadedAudio.uri}
      data-editor-audio-active={audioForSong ? "" : undefined}
      onSeeked={updatePosition}
      onPlaying={updatePosition}
      onPlay={(event) => { stopExactClip(); setLocalPlaying(!event.currentTarget.paused); updatePosition(); }}
      onPause={(event) => { setLocalPlaying(!event.currentTarget.paused); updatePosition(); }} onEnded={(event) => {
        if (!audioForSong) return;
        clearTransportClip();
        setLocalPlaying(false);
        const replay = audioForSong.replay;
        if (replay?.full && host.repeat() === "track") {
          playbackClock.seek(audioForSong.url, replay.startMs, view.performance.now());
          event.currentTarget.currentTime = 0;
        } else {
          playbackClock.seek(audioForSong.url, replay?.endMs ?? event.currentTarget.currentTime * 1000, view.performance.now());
        }
        updatePosition();
      }} />}
    <div className="lyssna-creator-body">
      {root && portal && <CreatorEnvironment.Provider value={{ root, portal, view, editorScale, read, isAuditioning, seekRevision: playbackClock.seekRevision,
        watchPosition, capture, waveform, spectrogram, findTempos, playbackRate: audioForSong && !auditioning ? rate : 1,
        transportPlaying, playbackVolume: volume,
        recording: current ? {
          percent: recordedPercent ?? 0, isLegacy: !!saved && saved.version !== 4, legacyPercent: previousPercent(saved, duration),
          deleting: deletingRecording, remove: removeRecording, exportAudio,
          message: captureState.message || undefined,
          start: !recordingAudio && !audioForSong && (saved?.version !== 4 || recordedPercent !== 100) ? () => void capture.start(current.uri) : undefined,
          stop: recordingAudio ? () => void capture.stop() : undefined,
          skipToMissing: !audioForSong && recordedPercent && recordedPercent < 100
            ? () => capture.skipToMissing(current.uri) : undefined,
          returnToSpotify: audioForSong?.replay ? releaseAudio : undefined,
        } : undefined,
        replayAvailable: !deletingRecording && !!playable && playable.frames >= playable.sampleRate / 2, replayCaptured,
        spectrumKey: audio?.buffer ? audio.url : "spotify", spectrumAudioUri: audio?.buffer ? audio.uri : undefined,
        recordedAudioMs: playable && !deletingRecording ? playable.frames * 1000 / playable.sampleRate : 0,
        openAudio, playClip, beginScrub, manageStoredData }}>
        <TtmlCreator host={host} state={state} onPlayer={player} onToggle={toggle} draftPreview={previewing || spotifyPreview}
          automationAllowed={!!allowed} waiting={waiting} manualSong={manualSong} onAutoFetch={() => setManualSong(current?.uri)}
          onSpeed={setSpeed} notify={notify} barSlot={previewing ? undefined : playbar?.wave ?? bar} playbar={playbar}
          onClose={close} renderSettings={renderSettings}
          onSubmitted={onSubmitted}
          reviewEditor={reviewEditor}
          localIsrc={localIsrc}
          instrumentalAction={track && !track.local && seed?.uri === current?.uri &&
            !seed?.lyrics?.lines.length && !seed?.lyrics?.instrumental
            ? <InstrumentalAction key={track.id} track={track} host={host} notify={notify} />
            : undefined}
          onResetToSource={async (song) => {
            if (track?.id !== song.id || host.track()?.id !== song.id) return;
            const sources = enabledSources(settings).filter(source => source !== "local");
            const lyrics = await currentCreatorLyrics(host, track, duration, sources, appleSyncPreference, allowLrcRedAi);
            if (!lyrics) return;
            const seeded = estimateTimes ? await seedTimings(host, lyrics, duration, song.id).catch(() => lyrics) : lyrics;
            if (host.track()?.id === song.id) return seeded;
          }}
          onParse={async (filename, text, song) => {
            const ms = song?.duration_ms ?? 0;
            const lyrics = /\.lrc$/i.test(filename)
              ? fromLrc("Imported LRC", text, text.replace(/^\s*\[[a-z]+:[^\]\r\n]*\][\t ]*$/gim, ""), ms)
              : parseLocalTtml(text);
            if (!lyrics) throw new Error("No lyric lines found.");
            // File imports keep their authored line boundaries. Automatic song lookup can still estimate words.
            return lyrics;
          }}
          onApply={async (song, _filename, text) => {
            try {
              await saveLocalLyrics([{ uri: song.uri, kind: "ttml", text, name: song.name,
                artists: song.artists.map(({ name }) => name).join(", "), image: song.album.images[0]?.url }]);
              dismissDraft(song.uri);
              notify("Lyrics saved for this song.");
              return true;
            } catch (why) { notify(String(why), true); return false; }
          }}
          onSubmit={async (song, text, review, appleOriginal, format, assist) => {
            const spotify: SpotifyTrack = song.spotify ?? { id: song.id, local: song.is_local ? true : undefined, title: song.name, cover: song.album.images[0]?.url ?? "",
              album: song.album.name, artists: song.artists.map(({ name }) => name).join(", "), artistLinks: song.artists };
            const target = song.is_local && current?.uri === song.uri ? { ...spotify, isrc: localIsrc } : spotify;
            return submitLyssnaTtml(new File([text], "lyrics.ttml"), target, host, review, appleOriginal, format, assist);
          }}
          renderPreview={(lyrics, position, song) => {
            const cover = current?.uri === song.uri ? track?.cover : song.album.images[0]?.url;
            const artwork = !settings.lyrics_hide_artwork && !settings.lyrics_compact;
            return <div className={`lyssna-creator-preview${settings.lyrics_artwork_right ? " artwork-right" : ""}`}
              data-rainbow-lyrics={rainbowMode(settings.lyrics_rainbow, true)}>
              {cover && (settings.lyrics_background === "animated" || settings.lyrics_background === "static") &&
                <Ambience image={cover} animate={isPlaying && settings.lyrics_background === "animated"}
                  reduceMotion={settings.reduce_motion} brightness={settings.lyrics_background_brightness} />}
              {artwork && <div className="lyssna-creator-preview-album">
                <TrackArtwork key={cover || song.id} src={cover} />
                <strong className="rainbow-text">{song.name}</strong>
                <span className="rainbow-text">{song.artists.map(({ name }) => name).join(", ")}</span>
              </div>}
              <div className="lyssna-creator-preview-lines">
                <CreatorPreviewLyrics lyrics={lyrics} positionMs={position} playing={isPlaying} settings={{ ...settings, reduce_motion: true }}
                  onSeek={(positionMs) => {
                    const offset = state.settings.lyric_offset_ms;
                    const target = Math.max(0, positionMs - offset);
                    player({ command: "seek", positionMs: target });
                    return target + offset;
                  }} />
              </div>
            </div>;
          }} />
      </CreatorEnvironment.Provider>}
    </div>
    {!previewing && !playbar && <div className="lyssna-creator-transport" ref={setBar} />}
    <div className="lyssna-creator-portals" ref={setPortal} />
    {notice && <p className="lyssna-creator-notice" role={notice.error ? "alert" : "status"}>{notice.message}</p>}
  </div>;
}
