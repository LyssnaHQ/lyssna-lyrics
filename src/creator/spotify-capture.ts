import { listen } from "../listen";
import { within } from "../request-timeout";
import { ignoreFailure } from "../ignore-failure";
import { createChangeListeners } from "../change-listeners";
import { createCaptureEncoder, trimMuteStart, type ReplayBatch } from "./capture-batches";
import { drainCapture } from "./capture-drain";
import { closePause, resumeGap, type CapturePause } from "./capture-pause";
import { minimumShoulderMs, seekSettlingMs, type GapRecovery } from "./recording-alignment";
import { captureBlockFrames, captureContext, captureStream } from "./capture-stream";
import { checkLocalPlayback, localPlaybackCheckMs, localPlaybackMessage, playbackIsLocal, watchLocalPlayback } from "../spotify-connect";
import type { Host } from "../host";
import { diagnosticLoggingEnabled, logDiagnostic } from "../diagnostics";
import { readSettingFlag, readSettings, saveSettings } from "../settings";
import { spotifySongUri } from "../spotify-song";
import { VISUALISER_BARS } from "../lyssna/visualiser-frame";
import { createLiveSampler, signalFloor } from "./live-visualiser";
import { SPECTRUM_WINDOW_SIZE } from "./spectrum-analysis";
import { cacheRecordingCodes } from "./recording-store";
import { createCapturedReplay, listRecordedTracks, recordedCoverage, savedAudioCleared, type RecordingPass, type ReplayPacket } from "./captured-replay";
import { configureRecordingMatches, recordingAliases, recordingKey, resolveRecording } from "./recording-identity";
import { openingConfirmationMs } from "./recording-origin";
import { estimateOrigin, maxLatencyMs, recordingClock, songStartMs, type TakeClock } from "./recording-clock";
import { autoRecordPlaylist } from "./auto-record-playlist";
import { creatorOwnsRepeat } from "./repeat";
import { repeatedBlocks, wholeBlocks } from "./recording-blocks";
import { v4HeadMs } from "./recording-timeline";
import { gapRecovery, gapSeek } from "./recording-gaps";
import {
  createRecordingRetry, retryLeadMs, urgentTailMs, type RecordingApproach, type RecordingTrack, type RecordingRewind,
} from "./recording-retry";
import { trackCapture } from "./capture-sessions";
import { recordingRoute, recoverRecordingOutput, watchOutputGuard } from "./recording-output";
import { confirmRecordingVolume, recordingVolume } from "./recording-volume";
import processorSource from "./live-spectrum-processor.js?inline-script";

type DisplayOptions = DisplayMediaStreamOptions & {
  preferCurrentTab: boolean;
  systemAudio: "exclude";
  windowAudio: "window" | "exclude";
  selfBrowserSurface: "include" | "exclude";
  monitorTypeSurfaces: "exclude";
  surfaceSwitching: "exclude";
};
type CaptureStatus = "idle" | "selecting" | "live";
type ReplayWindow = TakeClock & {
  uri: string; pass: RecordingPass; until?: number;
  paused?: CapturePause; resumed?: CapturePause; resumeAt?: number;
  verification?: RecordingRewind["gaps"]; retryCut?: boolean;
  missed?: { first: number; last: number; suspect: boolean };
  receivedThrough?: number; leading: ReplayPacket[]; heard: boolean;
  stats?: { packets: number; frames: number; suspects: number; peakPending: number; peakLagMs: number;
    peakHandlerMs: number; discontinuities: number; lastReport: number };
};
const silentPlaybackLimitMs = 8000;
const retryMessage = "Checking missing audio. Playback may jump back to retry.";
const retryFailedMessage = "Some audio is still missing. Use Skip to missing to try again.";
const dropoutMessage = "Possible audio dropout. Use Skip to missing to record the gap again.";
const pausedMessage = "Recording paused. Press Play to record.";
const preparingMessage = "Preparing recording.";
const visualiserInterval = 20;
// Spotify's confirmed pause position can trail its extrapolated clock.
const pauseBufferMs = 400;
const minimumVideo = { width: { max: 16 }, height: { max: 16 }, frameRate: { max: 1 } };

function captureError(error: unknown) {
  if (!(error instanceof Error)) return "Spotify couldn’t start audio sharing.";
  if (error.name === "NotAllowedError") return "Sharing was cancelled or blocked by this Spotify client (NotAllowedError).";
  return error.message || error.name;
}

type CaptureState = { status: CaptureStatus; message: string; skipComplete: boolean; retryMissing: boolean; scope?: string; volumeLocked?: boolean };
type CaptureTrack = RecordingTrack & { key: string };
type DeletedTrack = { uri: string; position: number; paused: boolean; restartRequestedUntil?: number };

export function createSpotifyCapture(host: Host, view: Window & typeof globalThis = window) {
  configureRecordingMatches(host, listRecordedTracks, cacheRecordingCodes);
  const desktop = view.location.hostname === "xpui.app.spotify.com";
  const sharePrompt = desktop ? "Choose the Spotify window and enable window audio." : "Choose this Spotify tab and enable tab audio.";
  const listeners = createChangeListeners();
  let state: CaptureState = { status: "idle", message: "", skipComplete: false, retryMissing: readSettingFlag("recording_retry_missing") };
  let session: { stop(message?: string): Promise<void>; audio?: MediaStreamTrack } | undefined;
  let stoppingSession: Promise<void> | undefined;
  let transportRevision = 0;
  let rewind: (RecordingRewind & { revision: number }) | undefined;
  let recoveryApproach: RecordingApproach | undefined;
  let recordingAllowed = false;
  let autoRecording = false;
  let retriesBlocked = false;
  let manualSeek: AbortController | undefined;
  let manualGap: {
    uri: string; start: number; end: number; attempt: number; survey?: GapRecovery; avoidZero: boolean;
  } | undefined;
  let skipContext: string | undefined;
  const skippedRecordings = new Set<string>();
  let recordingRevision = 0;
  let usingLocalAudio = false;
  let syncProcessing: ((checkVolume?: boolean) => void) | undefined;
  let resetTrackCapture: ((uri: string) => void) | undefined;
  let recordingTrack: CaptureTrack | undefined;
  let trackNumber = 0;
  let deletedTrack: DeletedTrack | undefined;
  let route: ReturnType<typeof recordingRoute> | undefined;
  let cancelVolumeWarning: (() => void) | undefined;
  let guideAccepted = false;
  let guideShown = false;
  const spectrum = new Uint8Array(VISUALISER_BARS);
  let spectrumTrack = "";
  let spectrumAt = 0;
  let spectrumRequestedAt = -Infinity;
  let requestedTrack: string | undefined;
  let requestedUri: string;

  function publish(next: CaptureState) {
    state = next;
    listeners.notify();
  }

  function setStatus(status: CaptureStatus) { publish({ ...state, status }); }
  function setMessage(message: string) { if (message !== state.message) publish({ ...state, message }); }
  const outputGuard = desktop ? watchOutputGuard(host, view, () => !!(session || stoppingSession || cancelVolumeWarning)) : undefined;
  if (desktop) {
    stoppingSession = recoverRecordingOutput(host)
      .catch(() => setMessage("Check Spotify's output and volume. Recording recovery failed."))
      .finally(() => { stoppingSession = undefined; outputGuard?.schedule(); });
  }
  const shouldSkipComplete = () => autoRecording && state.skipComplete && !creatorOwnsRepeat(host);
  const playlist = autoRecordPlaylist(host, syncRecordingTrack);

  function liveTrack(track: RecordingTrack) {
    if (manualSeek || recordingTrack !== track || state.status !== "live" || !playbackIsLocal()) return false;
    return recordingAllowed && !usingLocalAudio && host.trackUri() === track.uri &&
      host.duration() === track.duration && host.playing() && !host.paused() && !host.djNarrating();
  }

  function canAdvance(track: RecordingTrack) {
    return shouldSkipComplete() && liveTrack(track) && host.repeat() !== "track";
  }

  function canFill(track: RecordingTrack) {
    if (track.complete !== false || !route?.locked() || session?.audio?.muted) return false;
    if (!state.retryMissing) return canAdvance(track);
    return !retriesBlocked && recovery.ready() && liveTrack(track);
  }

  const gapNotice = () => [dropoutMessage, retryMessage, retryFailedMessage].includes(state.message);

  function syncVolumeLock() {
    const shouldLock = playbackIsLocal() && recordingTrack?.complete === false;
    // Keep the route stable across a track change while coverage is loading.
    if (!recordingTrack || recordingTrack.complete !== undefined) route?.setActive(shouldLock);
  }

  function syncAutoRecording(track: RecordingTrack) {
    // Reviewer and Creator own Repeat One. Allow gap repairs there, while canAdvance still blocks Next.
    if (autoRecording && !creatorOwnsRepeat(host) && playlist.hold(track.uri, state.retryMissing && track.complete === false)) return;
    if (canFill(track)) return recovery.sync(track, state.retryMissing);
    if (!track.complete || !canAdvance(track)) return;
    const context = host.playbackContextUri();
    if (context !== skipContext) {
      skipContext = context;
      skippedRecordings.clear();
    }
    // Let playback continue if shuffle or repeat returns to a song in the same run of saved tracks.
    if (track.advancing || skippedRecordings.has(track.uri)) return;
    track.advancing = true;
    void host.nextIf(() => {
      if (!canAdvance(track) || !track.complete || host.playbackContextUri() !== context || playlist.hold(track.uri)) return false;
      skippedRecordings.add(track.uri);
      transportRevision++;
      return true;
    }).catch(() => logDiagnostic?.("creator", "skip-saved-track-failed"))
      .finally(() => { track.advancing = false; });
  }

  async function checkCoverage(track: CaptureTrack) {
    const { uri } = track;
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (recordingTrack !== track || track.complete !== undefined) return;
      // Give a possible saved release a head start before switching the
      // output or raising volume. An unchanged route can capture immediately.
      const wait = route?.canLockUnchanged() ? "background" : "live";
      const saved = await within(recordedCoverage(uri, true, wait).then(value => value ?? null), 8000, view);
      if (recordingTrack !== track || track.complete !== undefined) return;
      if (recordingKey(uri) !== track.key) return syncRecordingTrack();
      if (saved !== undefined) {
        const complete = !!saved?.sealed;
        track.complete = complete;
        track.hasAudio = !!saved?.frames;
        logDiagnostic?.("creator", "capture-track-coverage", {
          trackNumber: track.trackNumber, durationMs: track.duration, complete, matchedByIsrc: recordingKey(uri) !== uri,
          savedFrames: saved?.frames, sampleRate: saved?.sampleRate, retry: state.retryMissing,
        });
        if (complete) playlist.sealed(uri);
        else skippedRecordings.clear();
        syncVolumeLock();
        if (autoRecording || state.retryMissing) syncRecordingTrack();
        return;
      }
      logDiagnostic?.("creator", "capture-coverage-unavailable", { attempt });
      if (attempt < 3) await new Promise(resolve => view.setTimeout(resolve, attempt * 500));
    }
    if (route) void session?.stop("Couldn't check saved recording progress.");
  }

  function syncRecordingTrack() {
    const canRecord = recordingAllowed && !usingLocalAudio;
    if (!syncProcessing || !canRecord || !autoRecording) playlist.stop();
    const uri = syncProcessing && (canRecord || deletedTrack) ? host.trackUri() : undefined;
    if (uri && uri !== deletedTrack?.uri) deletedTrack = undefined;
    if (deletedTrack && uri === deletedTrack.uri && !usingLocalAudio) {
      const position = host.position();
      const paused = host.paused();
      const requested = (deletedTrack.restartRequestedUntil ?? 0) > view.performance.now();
      const rewound = position + 65 < deletedTrack.position && paused === deletedTrack.paused;
      if (position >= 0 && position < songStartMs && (requested || rewound)) {
        resetTrackCapture?.(deletedTrack.uri);
        deletedTrack = undefined;
      } else if (Number.isFinite(position)) {
        deletedTrack.position = position;
        deletedTrack.paused = paused;
      }
    }
    const duration = canRecord && uri && uri !== deletedTrack?.uri ? host.duration() : 0;
    if (gapNotice() && (!duration || recordingTrack?.uri !== uri)) setMessage("");
    if (uri && duration > 0) {
      // A late release match can reveal a different partial or a finished
      // recording. Discard gap plans tied to the previous storage key.
      const key = recordingKey(uri);
      if (recordingTrack?.uri === uri && recordingTrack.duration === duration && recordingTrack.key === key) {
        syncAutoRecording(recordingTrack);
        return;
      }
      recovery.cancel();
      const target: CaptureTrack = { uri, key, duration, trackNumber: ++trackNumber,
        attempts: [], unavailableCount: 0, missingFrames: 0 };
      recordingTrack = target;
      void checkCoverage(target);
    } else {
      recovery.cancel();
      recordingTrack = undefined;
    }
    syncVolumeLock();
  }

  function confirmVolumeChanges(accept: (output?: string) => void) {
    const settings = readSettings();
    if (cancelVolumeWarning) return;
    const shownBefore = guideShown || settings.recording_prompt_seen === true;
    const showGuide = !guideAccepted && settings.show_recording_prompt !== false;
    cancelVolumeWarning = confirmRecordingVolume(view, desktop, shownBefore, showGuide, settings.recording_output,
      (confirmed, remember, output) => {
        cancelVolumeWarning = undefined;
        outputGuard?.schedule();
        if (!confirmed) return;
        guideAccepted = true;
        if (remember) {
          try { saveSettings({ ...readSettings(), show_recording_prompt: false }); }
          catch { logDiagnostic?.("creator", "recording-prompt-preference-save-failed"); }
        }
        accept(output);
      });
    outputGuard?.schedule();
    if (showGuide && !shownBefore) {
      guideShown = true;
      try { saveSettings({ ...readSettings(), recording_prompt_seen: true }); }
      catch { logDiagnostic?.("creator", "recording-prompt-seen-save-failed"); }
    }
  }

  const recordings = createCapturedReplay(
    (summary) => {
      if (summary.edges) logDiagnostic?.("creator", "capture-v4-saved-edges", {
        ...summary.edges, frames: summary.frames, sampleRate: summary.sampleRate, durationMs: summary.duration,
      });
      if (summary.sealed) playlist.sealed(summary.uri);
      const track = recordingTrack;
      if (track?.uri === summary.uri) {
        track.hasAudio = true;
        if (summary.sealed) recovery.cancel();
        else if (state.retryMissing) recovery.saved(track, summary);
      }
      if (track?.uri === summary.uri && (summary.sealed || track.complete === undefined)) {
        track.complete = !!summary.sealed;
        if (summary.edges && track.attempts.length) logDiagnostic?.("creator", "recording-retry-complete", {
          attempts: track.attempts.length, sampleRate: summary.sampleRate, frames: summary.frames,
        });
        if (summary.sealed && gapNotice()) setMessage("");
        syncVolumeLock();
      }
      for (const uri of recordingAliases(recordingKey(summary.uri)))
        view.dispatchEvent(new CustomEvent(recordedAudioSaved, { detail: { ...summary, uri } }));
      if (summary.sealed && shouldSkipComplete()) syncRecordingTrack();
    },
    () => {
      logDiagnostic?.("creator", "capture-write-failed");
      setMessage("Couldn’t save all recorded audio. Check Spotify’s local storage space.");
    },
    (match) => logDiagnostic?.("creator", "recording-overlap-aligned", match),
  );
  const { append: appendReplay, flush: flushReplay } = recordings;

  const recovery = createRecordingRetry(host, view, {
    flush: flushReplay,
    missing: recordings.missing,
    canFill,
    sync: syncRecordingTrack,
    revision: () => transportRevision,
    localPlaybackCheckMs,
    approach(next) {
      recoveryApproach = next;
    },
    moved(retry) {
      transportRevision++;
      rewind = retry && Number.isFinite(retry.ms) ? { ...retry, revision: transportRevision } : undefined;
    },
    notice(status) {
      if (status === "clear") {
        if (state.message === retryMessage) setMessage("");
      } else if (!state.message || gapNotice()) setMessage(status === "failed" ? retryFailedMessage : retryMessage);
    },
  });

  async function start(scope: string, outputId?: string) {
    if (session || stoppingSession) return;
    recoveryApproach = undefined;
    const devices = view.navigator.mediaDevices;
    if (!devices?.getDisplayMedia) {
      publish({ retryMissing: state.retryMissing, status: "idle", scope, skipComplete: false, message: "This Spotify client doesn't support audio sharing." });
      return;
    }

    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let timer = 0;
    let saveTimer = 0;
    let visualiserTimer = 0;
    let worklet: AudioWorkletNode | undefined;
    let stopWatching: (() => void) | undefined;
    let stopVolume: (() => void) | undefined;
    let flushReceivedAudio: ((drain: boolean) => Promise<void>) | undefined;
    let stopping: Promise<void> | undefined;
    let untrack: (() => void) | undefined;
    const startUri = host.trackUri();
    const startPosition = host.position();
    const wasPlaying = !!startUri && Number.isFinite(startPosition) && startPosition >= 0 && host.playing() && !host.paused();
    let pauseIssued = false;
    let restoringPlayback: Promise<void> | undefined;
    function restoreStartPlayback(ready = false) {
      return restoringPlayback ??= resumeSetupPause(ready).catch(ignoreFailure);
    }
    async function resumeSetupPause(ready: boolean) {
      if (!pauseIssued) return;
      // Only cancellation can race the initial pause. Once ready, respect
      // any playback the user already started while the picker was open.
      for (let wait = 0; !ready && wait < 200 && host.trackUri() === startUri &&
          host.playing() && !host.paused(); wait++)
        await new Promise<void>(resolve => view.setTimeout(resolve, 10));
      const stillPaused = () => host.trackUri() === startUri && host.paused();
      if (!stillPaused()) return;
      if (ready) await host.seek(Math.round(startPosition), () => session === active && stillPaused()).catch(ignoreFailure);
      await host.toggleIf(stillPaused);
    }
    const recordingCleared = (event: Event) => {
      playlist.stop();
      recordings.resetRepairs();
      const uri = (event as CustomEvent<string | undefined>).detail;
      if (!uri || host.trackUri() === uri) manualSeek?.abort();
      if (uri && host.trackUri() === uri) {
        // Keep sharing without immediately recreating the recording for this playthrough.
        deletedTrack = { uri, position: host.position(), paused: host.paused() };
        resetTrackCapture?.(uri);
        recordingRevision++;
        skippedRecordings.delete(uri);
      }
      if (uri && uri !== recordingTrack?.uri) return;
      recovery.cancel();
      recordingTrack = undefined;
      syncRecordingTrack();
    };
    const leaving = () => { void stop("", false); };
    const stop = (notice = "", drain = !notice) => {
      if (stopping) return stopping;
      if (session !== active) return Promise.resolve();
      session = undefined;
      manualSeek?.abort();
      spectrumAt = 0;
      view.clearInterval(timer);
      view.clearInterval(saveTimer);
      view.clearInterval(visualiserTimer);
      view.removeEventListener(savedAudioCleared, recordingCleared);
      view.removeEventListener("pagehide", leaving);
      // A cancelled or failed start must not leave playback paused.
      const playback = restoreStartPlayback();
      const restoring = route?.stop();
      route = undefined;
      stopDeviceWatch();
      stopWatching?.();
      stopVolume?.();
      syncProcessing = undefined;
      resetTrackCapture = undefined;
      const finishing = flushReceivedAudio?.(drain);
      playlist.stop();
      recovery.cancel();
      recordingTrack = undefined;
      deletedTrack = undefined;
      skippedRecordings.clear();
      stream?.getTracks().forEach((track) => track.stop());
      const finish = () => {
        worklet?.port.close();
        worklet?.disconnect();
        if (context) void context.close().catch(ignoreFailure);
        return flushReplay();
      };
      const saved = finishing ? finishing.then(finish, finish) : finish();
      stopping = stoppingSession = Promise.all([saved, restoring, playback]).then(() => {}).finally(() => {
        recordings.resetRepairs();
        untrack?.();
        stoppingSession = undefined;
        outputGuard?.schedule();
      });
      publish({ retryMissing: state.retryMissing, status: "idle", message: notice, scope, skipComplete: false });
      return stopping;
    };
    const active = { stop };
    session = active;
    view.addEventListener("pagehide", leaving);
    const stopDeviceWatch = watchLocalPlayback(() => {
      if (!playbackIsLocal()) void stop("Recording stopped. " + localPlaybackMessage);
    });
    view.addEventListener(savedAudioCleared, recordingCleared);
    untrack = trackCapture(stop);
    publish({ retryMissing: state.retryMissing, status: "selecting", message: sharePrompt, scope, skipComplete: false });
    try {
      const here = await checkLocalPlayback();
      if (session !== active) return;
      if (!here) {
        await stop(localPlaybackMessage);
        return;
      }
      if (wasPlaying) {
        await host.toggleIf(() => {
          if (session !== active || host.trackUri() !== startUri || !host.playing() || host.paused()) return false;
          pauseIssued = true;
          return true;
        });
        for (let wait = 0; pauseIssued && wait < 100 && host.playing() && !host.paused() && session === active; wait++)
          await new Promise<void>(resolve => view.setTimeout(resolve, 10));
        if (session !== active) return;
        logDiagnostic?.("creator", "capture-arming", {
          positionMs: startPosition, paused: host.paused(), wasPlaying, pauseIssued,
        });
      }
      // Capture Spotify's normal output before the share picker can change it.
      route = recordingRoute(host, outputId, message => {
        if (session === active) void stop(message);
        else if (!session) setMessage(message);
      }, () => {
        if (session === active) {
          publish({ ...state, volumeLocked: route?.locked() });
          syncProcessing?.(true);
        }
      });
      context = captureContext(view.AudioContext);
      void context.resume().catch(ignoreFailure);
      const options: DisplayOptions = {
        video: { displaySurface: desktop ? "window" : "browser", ...minimumVideo },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          restrictOwnAudio: false,
          suppressLocalAudioPlayback: false,
        } as MediaTrackConstraints,
        preferCurrentTab: !desktop,
        systemAudio: "exclude",
        windowAudio: desktop ? "window" : "exclude",
        selfBrowserSurface: desktop ? "exclude" : "include",
        monitorTypeSurfaces: "exclude",
        surfaceSwitching: "exclude",
      };
      // Resolve saved releases while the picker is open. Never delay the
      // user gesture or open an audio route for this metadata request.
      const initial = scope === "auto" ? recordingAllowed && host.trackUri() : scope;
      if (initial) void resolveRecording(initial, undefined, "background").catch(ignoreFailure);
      stream = await devices.getDisplayMedia(options);
      if (session === active && !await checkLocalPlayback()) await stop(localPlaybackMessage);
      if (session !== active) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const [video] = stream.getVideoTracks();
      const [audio] = stream.getAudioTracks();
      if (!audio || audio.readyState !== "live") {
        throw new Error(desktop ? "The picker didn’t supply window audio. Enable Share window audio if offered." :
          "Spotify didn’t share an audio track. Enable tab audio in the picker if offered.");
      }
      const validSource = () => {
        if (video?.readyState !== "live") return false;
        if (desktop) return video.getSettings().displaySurface === "window" && audio.label === "Application Audio";
        return video.getSettings().displaySurface === "browser";
      };
      if (!validSource()) throw new Error(sharePrompt);
      // Keep the track for source and end checks, without consuming its images.
      video.enabled = false;

      // Keep a partial recording on one sample grid. New recordings prefer the shared stream's rate.
      await flushReplay();
      const prior = scope === "auto" ? undefined : await within(recordedCoverage(scope, true, "live"), 8000, view);
      if (session !== active) return;
      session.audio = audio;
      const streamSettings = audio.getSettings() as MediaTrackSettings & { latency?: number };
      const preferredRate = prior?.sampleRate ?? streamSettings.sampleRate;
      if (preferredRate && preferredRate !== context.sampleRate) {
        const previous = context;
        try { context = captureContext(view.AudioContext, preferredRate); }
        catch (error) { if (prior) throw error; }
        if (context !== previous) {
          void previous.close().catch(ignoreFailure);
          void context.resume().catch(ignoreFailure);
        }
      }

      const stopped = () => stop("Spotify audio sharing ended.", true);
      video.addEventListener("ended", stopped, { once: true });
      audio.addEventListener("ended", stopped, { once: true });
      // Only connect audio from the picker. No video frames are read or stored.
      const source = context.createMediaStreamSource(new view.MediaStream([audio]));
      const audioContext = context;
      let blockFrames = captureBlockFrames(audioContext);
      // Spotify is already locked at full volume. Store the shared PCM at unity.
      logDiagnostic?.("creator", "capture-v4-format", {
        blockFrames, configurableBlocks: "renderQuantumSize" in audioContext,
        streamRate: streamSettings.sampleRate, contextRate: audioContext.sampleRate, savedRate: prior?.sampleRate ?? audioContext.sampleRate,
        streamLatencyMs: streamSettings.latency === undefined ? undefined : streamSettings.latency * 1000,
        baseLatencyMs: audioContext.baseLatency * 1000, outputLatencyMs: audioContext.outputLatency * 1000,
      });
      let clippingReported = false;
      const initialVolume = host.volume();
      let volume = Number.isFinite(initialVolume) ? initialVolume : 1;
      const updateCaptureVolume = (next: number) => {
        if (next === volume || !Number.isFinite(next) || next < 0 || next > 1) return;
        if (!next || !volume) transportRevision++;
        volume = next;
        return true;
      };
      stopVolume = host.watchVolume(next => { if (updateCaptureVolume(next)) syncProcessing?.(); });
      let previousClock: { uri: string; ms: number; now: number; transportRevision: number } | undefined;
      let lastUri: string | undefined;
      let recordedRevision = recordingRevision;
      let recordingFrom = 0;
      let captureFrom = 0;
      let replay: ReplayWindow | undefined;
      let nextReplayId = 0;
      let pause: CapturePause | undefined;
      const replayWindows = new Map<number, ReplayWindow>();
      let receivedPcm = false;
      let queuedAudio = false;
      let reportedStall = false;
      let waitingSince: number | undefined;
      let suspendedSince = 0;
      let silentFrom: number | undefined;
      const inspectAudio = (samples: Float32Array) => {
        if (silentFrom === undefined) return;
        for (let i = 0; i < samples.length; i++) {
          if (Math.abs(samples[i]) > signalFloor) {
            silentFrom = undefined;
            break;
          }
        }
      };
      setStatus("live");
      setMessage(preparingMessage);
      function musicTrackUri() {
        if (!recordingAllowed || !volume || usingLocalAudio || host.djNarrating()) return;
        if (syncProcessing && (!route?.locked() || volume < recordingVolume - 0.0001)) return;
        return host.trackUri();
      }

      const sampleRate = audioContext.sampleRate;
      const timing = recordingClock(audioContext, streamSettings.latency);
      const { toFrame } = timing;
      const encodeCapture = createCaptureEncoder(sampleRate);
      const input = captureStream(audio, audioContext, pauseBufferMs, interrupted);
      function interrupted(first: number, last: number, suspect = false) {
        if (!state.retryMissing || !replay || last <= replay.from ||
            previousClock?.transportRevision !== transportRevision) return;
        // On a rewind the first packet can be pre-roll from the previous
        // pass. Prefer a new input gap over that gap or possible silence.
        if (!suspect || replay.missed?.suspect !== false) replay.missed = { first, last, suspect };
        if (replay.heard || recordingTrack?.hasAudio) retryMissed(replay);
      }

      function checkResume(window: ReplayWindow, data: ReplayBatch, current: boolean, zero?: ReplayBatch) {
        const pause = window.resumed;
        if (!pause?.signal || pause.checked || !state.retryMissing) return;
        const origin = window.origin ?? estimateOrigin(window);
        if (origin === undefined) return;
        const first = resumeFrame(window) - origin;
        const after = resumeGap(pause, data, first, zero, input.bounds);
        if (after === undefined) return;
        window.leading.length = 0;
        logDiagnostic?.("creator", "capture-resume-gap", {
          pass: window.id, pausedMs: pause.ms, startFrame: pause.cut ?? first + origin,
          endFrame: after + origin, sampleRate,
        });
        if (current) interrupted(first, after, true);
      }

      function retryMissed(window: ReplayWindow) {
        const track = recordingTrack;
        const gap = window.missed;
        // A short tail may finish before the nine clock samples arrive.
        const origin = window.origin ?? (window.resumed ? estimateOrigin(window) : undefined);
        if (!gap || origin === undefined || window.opening || track?.uri !== window.uri) return;
        const resume = resumeFrame(window) - origin;
        const cut = gap.suspect && gap.first <= resume && gap.last >= resume ? window.resumed?.cut : undefined;
        const first = cut === undefined ? Math.max(window.from, resume) : cut - origin;
        if (gap.last <= first) { window.missed = undefined; return; }
        if (!window.heard && !track.hasAudio) {
          // Short tracks can end before the pause buffer reaches storage.
          // Require audible input from this take before requesting a retry.
          const batch = window.pending.at(-1);
          if (!batch || batch.suspect ||
              !batch.samples.subarray(Math.max(0, first - batch.firstFrame) * 2).some(v => Math.abs(v) > signalFloor)) return;
        }
        window.missed = undefined;
        if (!state.retryMissing || previousClock?.transportRevision !== transportRevision) return;
        if (gap.suspect && gap.first < first && window.resumed?.signal === false) return;
        const shift = window.pass.placement?.offsetMs ?? 0;
        const start = Math.max(0, (cut ?? Math.max(gap.first, first) + origin) * 1000 / sampleRate + shift);
        const end = (gap.last + origin) * 1000 / sampleRate + shift;
        if (start > 0 || end > v4HeadMs) {
          const block = gap.suspect && (wholeBlocks(gap.first, gap.last, blockFrames) || window.resumed?.after === gap.last);
          const latencyMs = window.latencyMs ?? 0;
          recovery.interrupted(track, { start, end, suspect: gap.suspect, rate: sampleRate, latencyMs, blockFrames,
            blockOrigin: block ? origin + toFrame(latencyMs) : undefined });
        }
      }

      function resumeFrame(window: ReplayWindow) {
        return toFrame(window.resumeAt ?? 0) + (window.resumed?.extra ?? 0);
      }

      function endFrame(window: ReplayWindow, origin: number) {
        // An overlap match can move the current take earlier. Collect the
        // corresponding extra input frames before cutting off the fade.
        return toFrame(window.duration) - origin - toFrame(window.pass.placement?.offsetMs ?? 0);
      }

      // A dropout can end a packet early. Measure the buffered span in
      // render frames so alerts cannot shorten clock or opening confirmation.
      function buffering(pending: ReplayBatch[]) {
        const last = pending.at(-1)!;
        return last.firstFrame + last.samples.length / 2 - pending[0].firstFrame < sampleRate;
      }

      function writeReplay(window: ReplayWindow, closing = false) {
        if (!window.pending.length) return;
        if (closing && window.retryCut) {
          // A rewind can split an ongoing dropout before sound returns.
          // Leave those trailing zeros for the incoming pass.
          const last = window.pending.at(-1)!;
          trimMuteStart(window.pending, last.firstFrame + last.samples.length / 2, input.bounds.limit);
          if (!window.pending.length) return;
        }
        if (window.origin === undefined) {
          if (!closing && buffering(window.pending)) return;
          window.origin = estimateOrigin(window);
          if (window.origin === undefined) return;
        }
        if (window.opening) {
          const clockOrigin = window.origin;
          const lastBatch = window.pending.at(-1)!;
          // Keep the complete search interval together, including a quiet
          // pre-roll, until we can choose one origin for this entire pass.
          if (!closing && lastBatch.firstFrame + lastBatch.samples.length / 2 < -clockOrigin + toFrame(maxLatencyMs + openingConfirmationMs)) return;
          timing.alignOpening(window, clockOrigin, window === replay, state.retryMissing);
        }
        if (window.confirmLead && !closing) {
          // For an ambiguous opening, keep the first second of audio
          // together until the first write or a confirmed pause.
          if (window.paused || buffering(window.pending)) return;
          window.confirmLead = false;
        }
        let end = Math.min(window.until ?? Infinity, endFrame(window, window.origin));
        const resume = resumeFrame(window);
        if (closing && window.paused && state.retryMissing) {
          const edge = window.paused;
          end = closePause(edge, window.pending, Math.max(window.from, resume - window.origin), end, window.origin, input.bounds, window.resumed);
          if (window.confirmLead && edge.extra && (edge === pause || replay?.resumed === edge)) {
            window.origin -= edge.extra;
            timing.confirm(edge.extra, replay?.resumed === edge ? replay : undefined);
            edge.extra = 0;
          }
        }
        const first = Math.max(window.from, window.resumed?.after ?? 0, resume - window.origin);
        // Keep the newest packets in memory until a late pause update can no
        // longer move their end back. Already saved audio is protected from overwrites.
        const readyThrough = closing || window.until !== undefined ? Infinity : toFrame(audioContext.currentTime * 1000 - pauseBufferMs);
        // Use the received frame clock as well as the render clock. Queued
        // messages may arrive late together after a main-thread stall.
        const newest = window.pending.at(-1)!;
        // An unfinished run of silent blocks still needs its leading edge.
        const latest = newest.firstFrame + newest.samples.length / 2;
        const safeThrough = Math.min(newest.holdFrom ?? Infinity, latest - input.bounds.limit) - 1;
        while (window.pending.length) {
          const batch = window.pending[0];
          const start = Math.max(batch.firstFrame, first);
          const last = Math.min(batch.firstFrame + batch.samples.length / 2, end);
          if (last > readyThrough || (!closing && batch.firstFrame + batch.samples.length / 2 > safeThrough)) break;
          window.pending.shift();
          if (last <= start) continue;
          const verify = window.verification;
          // A whole-block stall on another retry is still ambiguous. Keep
          // the audio on both sides, but leave those zeros out of the join.
          if (batch.suspect && verify && repeatedBlocks(verify, start, last, window.origin, sampleRate, blockFrames)) continue;
          const { samples, clipped, audible } = encodeCapture(batch, start, last, !window.heard);
          if (!clippingReported && clipped) {
            clippingReported = true;
            logDiagnostic?.("creator", "capture-v4-clipping", { sampleRate, positionMs: (start + window.origin) * 1000 / sampleRate });
          }
          const packet: ReplayPacket = { uri: window.uri, duration: window.duration, startFrame: start + window.origin,
            sampleRate, samples, pass: window.pass,
            suspect: batch.suspect && start + window.origin > 0 && last < endFrame(window, window.origin) &&
              !(batch.firstFrame < first && window.resumed?.signal === false) };
          if (!window.heard) {
            if (audible < 0) {
              window.leading.push(packet);
              if (window.leading.length > silentPlaybackLimitMs / 100) window.leading.shift();
              continue;
            }
            window.heard = true;
            const firstFrame = window.leading[0]?.startFrame ?? packet.startFrame;
            const audibleFrame = packet.startFrame + Math.floor(audible / 2);
            if (firstFrame <= 0 && audibleFrame >= 0) logDiagnostic?.("creator", "capture-v4-first-audio", {
              pass: window.id, firstCapturedMs: firstFrame * 1000 / sampleRate, audibleMs: audibleFrame * 1000 / sampleRate,
            });
            if (window.resumeAt !== undefined) {
              logDiagnostic?.("creator", "capture-resume-first-audio", {
                pausedMs: window.resumeAt,
                firstCapturedMs: firstFrame * 1000 / sampleRate,
                firstAudibleMs: audibleFrame * 1000 / sampleRate,
                firstSavedMs: (window.leading[0]?.startFrame ?? packet.startFrame) * 1000 / sampleRate,
              });
            }
            window.leading.splice(0).forEach(appendReplay);
          }
          if (!queuedAudio) logDiagnostic?.("creator", "capture-first-audio-queued", { volume, sampleRate });
          queuedAudio = true;
          appendReplay(packet);
        }
      }
      function reportPackets(window: ReplayWindow, closed: boolean) {
        const stats = window.stats;
        if (!stats) return;
        window.pass.report?.("capture-packet-summary", {
          closed, packets: stats.packets, frames: stats.frames, suspects: stats.suspects,
          discontinuities: stats.discontinuities, peakPending: stats.peakPending,
          peakLagMs: stats.peakLagMs, peakHandlerMs: stats.peakHandlerMs,
          pending: window.pending.length, heard: window.heard, receivedThrough: window.receivedThrough,
          origin: window.origin, until: window.until, retryCut: window.retryCut, offsetMs: window.pass.placement?.offsetMs,
        });
      }
      flushReceivedAudio = async drain => {
        const cutoff = toFrame(input.clock());
        for (const [id, window] of replayWindows) {
          if (window.uri === deletedTrack?.uri || (recordingTrack?.uri === window.uri && recordingTrack.complete)) replayWindows.delete(id);
          else window.until = Math.min(window.until ?? Infinity, cutoff);
        }
        if (drain && worklet && audioContext.state === "running" && replayWindows.size &&
            (video.readyState === "ended" || validSource())) {
          // A deletion while the port is draining also wins over late packets.
          const stopListening = listen(view, savedAudioCleared, event => {
            const uri = (event as CustomEvent<string | undefined>).detail;
            for (const [id, window] of replayWindows) if (!uri || window.uri === uri) replayWindows.delete(id);
          });
          try {
            await drainCapture(worklet.port, view, cutoff, batch => {
              const window = replayWindows.get(batch.id);
              if (!window) return;
              input.queue(window.pending, batch);
              if (window.resumed) checkResume(window, batch, false);
            });
          } finally { stopListening(); }
        }
        for (const window of replayWindows.values()) {
          writeReplay(window, true);
          reportPackets(window, true);
        }
        replayWindows.clear();
      };

      function closeReplay(cutoff?: number, collect = cutoff) {
        if (!replay) return;
        replay.until = cutoff;
        worklet?.port.postMessage({ until: collect });
        replay = undefined;
      }
      resetTrackCapture = (uri) => {
        for (const [id, window] of replayWindows) if (window.uri === uri) replayWindows.delete(id);
        closeReplay();
        previousClock = undefined;
        pause = undefined;
        recordingFrom = 0;
        recordedRevision = recordingRevision;
      };

      const captureClock = () => {
        if (session !== active) return;
        if (!validSource()) { stop("Spotify audio sharing ended when the source changed."); return; }
        const uri = musicTrackUri();
        const now = view.performance.now();
        const audioMs = input.clock();
        if (!uri) recordingFrom = audioMs;
        const ms = host.position();
        const paused = host.paused();
        const playing = !paused && host.playing();
        const duration = host.duration();
        if (!uri || !playing || !Number.isFinite(ms) || duration <= 0) {
          const beforePause = previousClock;
          const samePosition = uri && paused && Number.isFinite(ms) && beforePause?.uri === uri &&
            beforePause.transportRevision === transportRevision && recordedRevision === recordingRevision &&
            ms >= beforePause.ms - pauseBufferMs && ms <= beforePause.ms + (now - beforePause.now) + seekSettlingMs;
          if (samePosition) {
            if (replay?.opening && replay.origin !== undefined && replay.pending.length)
              timing.alignOpening(replay, replay.origin, true, state.retryMissing);
            pause = { uri, ms, transportRevision, ...timing.pause() };
            const origin = replay && (replay.origin ?? estimateOrigin(replay));
            const shift = toFrame(replay?.pass.placement?.offsetMs ?? 0);
            const cutoff = origin === undefined ? toFrame(audioMs) : Math.min(toFrame(audioMs + maxLatencyMs), toFrame(ms) - origin - shift);
            if (replay) {
              replay.paused = pause;
              logDiagnostic?.("creator", "capture-paused", {
                positionMs: ms, previousMs: beforePause.ms, tailMs: (cutoff - toFrame(audioMs)) * 1000 / sampleRate,
              });
            }
            closeReplay(cutoff, state.retryMissing && pause.leadFrames > 0 ?
              Math.min(toFrame(audioMs + maxLatencyMs), cutoff + pause.leadFrames + 1) : cutoff);
          } else if (!pause || pause.uri !== uri || playing || pause.transportRevision !== transportRevision || Math.abs(pause.ms - ms) > 65 ||
            recordedRevision !== recordingRevision) {
            if (paused && replay) {
              logDiagnostic?.("creator", "capture-pause-buffer-skipped", {
                pausedMs: ms, previousMs: previousClock?.ms,
                sameTrack: uri === previousClock?.uri,
                transportChanged: transportRevision !== previousClock?.transportRevision,
                recordingModeChanged: recordedRevision !== recordingRevision,
              });
            }
            pause = undefined;
            const tail = replay?.origin !== undefined && beforePause && beforePause.ms >= replay.duration - pauseBufferMs
              ? endFrame(replay, replay.origin) : undefined;
            closeReplay(tail !== undefined && tail <= toFrame(audioMs + maxLatencyMs) ? tail : undefined);
          }
          previousClock = undefined;
          suspendedSince = 0;
          return;
        }
        if (audioContext.state !== "running") {
          previousClock = undefined;
          pause = undefined;
          closeReplay();
          if (!suspendedSince) {
            suspendedSince = now;
            void audioContext.resume().catch(ignoreFailure);
          }
          if (now - suspendedSince > 3000) stop("Spotify couldn’t start the audio analyser.");
          return;
        }
        suspendedSince = 0;
        if (!recovery.acceptPosition(ms)) return;
        const playback = { uri, ms, transportRevision };
        const switched = !!lastUri && lastUri !== uri;
        // A seek for the incoming song can be dispatched before the capture
        // clock observes the switch. Keep only a matching URI and position.
        if (recoveryApproach && (recoveryApproach.uri !== uri ||
            Math.abs(ms - recoveryApproach.target) > recoveryApproach.tolerance)) {
          logDiagnostic?.("creator", "capture-approach-ended", {
            switched, sameTrack: recoveryApproach.uri === uri, positionMs: ms, seekMs: recoveryApproach.target,
            toleranceMs: recoveryApproach.tolerance, checked: !!recoveryApproach.recovery?.target?.checked,
          });
          recoveryApproach = undefined;
        }
        const recordingResumed = recordedRevision !== recordingRevision;
        lastUri = uri;
        recordedRevision = recordingRevision;
        const discontinuity = !previousClock || switched || recordingResumed || playback.transportRevision !== previousClock.transportRevision ||
          playback.ms < previousClock.ms - 40 || Math.abs(playback.ms - previousClock.ms - (now - previousClock.now)) > 100;
        // Check the playback clock even when the shared stream delivers no samples.
        // Spotify may report progress in larger steps than the sample alignment tolerance.
        if (silentFrom === undefined || !previousClock || switched || recordingResumed ||
          transportRevision !== previousClock.transportRevision || ms < previousClock.ms - 40 ||
          ms - previousClock.ms > now - previousClock.now + 1000) silentFrom = ms;
        if (ms - silentFrom >= silentPlaybackLimitMs) {
          void stop("Playback advanced without audio for 8 seconds. Share Spotify again with audio enabled.");
          return;
        }
        if (discontinuity || (worklet && !replay)) {
          const cut = !switched && previousClock && previousClock.transportRevision !== transportRevision &&
            rewind?.revision === transportRevision ? rewind : undefined;
          rewind = undefined;
          const verifyFrom = cut && (cut.gaps || cut.seek > 0) && cut.seek < songStartMs ? cut.seek : undefined;
          const resumed = !recordingResumed && pause?.uri === uri && pause.transportRevision === transportRevision &&
            ms >= pause.ms - 65 && ms <= pause.ms + pauseBufferMs ? pause : undefined;
          const resumeAt = resumed?.ms ?? verifyFrom;
          if (pause && !resumed) {
            logDiagnostic?.("creator", "capture-resume-buffer-skipped", {
              pausedMs: pause.ms, positionMs: ms, sameTrack: pause.uri === uri,
              transportChanged: pause.transportRevision !== transportRevision, recordingModeChanged: recordingResumed,
            });
          }
          // A buffered opening can establish a better delay than the
          // reported one. Keep it for this song's resumes and retries.
          if (!resumed && !cut) timing.reset();
          pause = undefined;
          if (recordingTrack) recordingTrack.resumeCheck = resumed ?
            Math.min(duration - retryLeadMs, ms + pauseBufferMs) : undefined;
          const usePreroll = resumeAt !== undefined || ms < songStartMs;
          captureFrom = usePreroll ? audioMs : audioMs + seekSettlingMs;
          if (recordingResumed) recordingFrom = audioMs;
          if (worklet) {
            let finishAt: number | undefined;
            if (replay && previousClock && replay.origin !== undefined) {
              // A natural transition may arrive before the final audio block.
              const end = endFrame(replay, replay.origin);
              // A requested rewind can also land at zero. Only a natural
              // handoff can still supply the old song's last frames.
              if (transportRevision === previousClock.transportRevision && !recordingResumed &&
                  ms < songStartMs && previousClock.ms >= replay.duration - pauseBufferMs &&
                  end <= toFrame(audioMs + maxLatencyMs)) {
                // Next can arrive a little before the nominal ending.
                // Stop the old window at the incoming track's first frame.
                const latency = timing.delay(now);
                finishAt = Math.min(end, toFrame(audioMs) - toFrame(ms) + toFrame(latency));
              }
              // The host can advance after our last progress event. Cut at the
              // actual rewind request so the right shoulder is not shortened.
              replay.retryCut = !!cut;
              replay.until = finishAt ?? toFrame(cut?.ms ?? previousClock.ms) - replay.origin - toFrame(replay.pass.placement?.offsetMs ?? 0);
            }
            if (cut && replay?.resumed?.after !== undefined) {
              // Let enough real audio drain to verify the end of a rest.
              // Never take samples that could belong to the new seek.
              const wanted = replay.resumed.after + toFrame(minimumShoulderMs);
              if (wanted > toFrame(audioMs) && wanted <= toFrame(audioMs + (replay.latencyMs ?? 0)))
                finishAt = replay.until = wanted;
            }
            const from = usePreroll ? Math.max(recordingFrom, audioMs - pauseBufferMs) : captureFrom;
            // Never re-anchor a seek, a mid-song resume or a gapless
            // handoff to the preceding song's audio.
            const starting = !previousClock || (!switched && previousClock.ms < songStartMs && !replay?.heard &&
              previousClock.transportRevision === transportRevision);
            const opening = starting && ms < songStartMs && (resumeAt === undefined || resumeAt === 0) && !recordingTrack?.hasAudio;
            // Only a new take needs the display metadata.
            const song = host.track();
            const approach = recoveryApproach?.uri === uri &&
              Math.abs(ms - recoveryApproach.target) <= recoveryApproach.tolerance ? recoveryApproach : undefined;
            const retryRecovery = approach ? approach.recovery : cut?.recovery;
            const passId = ++nextReplayId;
            const number = recordingTrack?.uri === uri ? recordingTrack.trackNumber : undefined;
            const report: RecordingPass["report"] = (event, fields) =>
              logDiagnostic?.("creator", event, { trackNumber: number, pass: passId, blockFrames, ...fields });
            replay = { id: passId, uri, duration, from: toFrame(from), resumeAt, resumed, opening, verification: cut?.gaps,
              pass: {
                // Skip field construction when diagnostics are toggled off mid-take.
                get report() { return logDiagnostic ? report : undefined; },
                recovery: retryRecovery,
                track: song?.title && song.artists && spotifySongUri(song.id) === uri ? {
                  uri, title: song.title, artists: song.artists, album: song.album, cover: song.cover, duration,
                } : undefined,
              }, offsets: [], sampledAt: -Infinity, pending: [], leading: [], heard: false };
            replayWindows.set(replay.id, replay);
            replay.pass.report?.("capture-window", {
              durationMs: duration, positionMs: ms, audioMs, fromFrame: replay.from, opening, switched, recordingResumed,
              previousMs: previousClock?.ms, clockElapsedMs: previousClock && now - previousClock.now,
              transportChanged: previousClock && previousClock.transportRevision !== transportRevision,
              resumed: !!resumed, resumeAt, preroll: usePreroll && !approach && !cut,
              cut: !!cut, seekMs: approach?.target ?? cut?.seek, toleranceMs: approach?.tolerance,
              reachMs: retryRecovery?.reachMs, targetMs: retryRecovery?.target?.startMs,
            });
            if (approach || retryRecovery) logDiagnostic?.("creator", "capture-v4-recovery", {
              pass: replay.id, strategy: retryRecovery?.reachMs ? "wide" : "ordinary",
              reachMs: retryRecovery?.reachMs, matchedApproach: !!approach,
            });
            // Watch one packet ahead of the retry window, allowing for clock skew.
            const alertFrom = state.retryMissing ? toFrame(audioMs + duration - ms - urgentTailMs - 150) : undefined;
            const overlap = resumed?.leadFrames ? resumed.leadFrames - resumed.early + 1 : undefined;
            // A pause resume wants the preroll overlap. A rewind is a new
            // position: old preroll would prepend unrelated audio and leave
            // a fake signal-zero-signal seam at the start of the replay.
            worklet.port.postMessage({
              id: replay.id, resume: usePreroll, preroll: usePreroll && !approach && !cut, overlap, finishAt, alertFrom,
            });
            if (resumeAt !== undefined) logDiagnostic?.("creator", "capture-resumed", { pausedMs: resumeAt, positionMs: ms });
          }
        }
        if (replay && replay.origin === undefined) timing.sample(replay, ms, audioMs, now);
        previousClock = { ...playback, now };
        return { uri, duration, ms, audioMs };
      };
      // Keep FFTs off the real-time capture thread. A busy UI may skip a
      // visual frame without delaying the audio that goes to storage.
      const startVisualiser = () => {
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = SPECTRUM_WINDOW_SIZE;
        source.connect(analyser);
        let sample: ReturnType<typeof createLiveSampler> | undefined;
        visualiserTimer = view.setInterval(() => {
          const clock = captureClock();
          if (!clock || clock.audioMs < captureFrom || audio.muted) return;
          if (worklet && view.performance.now() - spectrumRequestedAt > 250) return;
          // Connect immediately for the analyser's sample history. Allocate
          // FFT tables and buffers only when the first frame needs them.
          sample ??= createLiveSampler(analyser, inspectAudio);
          if (!sample(spectrum)) return;
          spectrumTrack = clock.uri;
          spectrumAt = view.performance.now();
        }, visualiserInterval);
      };
      startVisualiser();
      saveTimer = view.setInterval(recordings.flushLive, 1000);
      try {
        const url = view.URL.createObjectURL(new view.Blob([processorSource], { type: "text/javascript" }));
        try { await audioContext.audioWorklet.addModule(url); }
        finally { view.URL.revokeObjectURL(url); }
        if (session !== active) return;
        const node = new view.AudioWorkletNode(audioContext, "lyssna-live-spectrum", {
          processorOptions: { pauseBufferMs },
          outputChannelCount: [1],
        });
        worklet = node;
        const output = audioContext.createGain();
        output.gain.value = 0;
        node.port.onmessage = ({ data }: MessageEvent<ReplayBatch | { closed: number } | { blockFrames: number } |
          { discontinuity: { id: number | null; frames: number } }>) => {
          if ("blockFrames" in data) {
            if (session !== active) return;
            logDiagnostic?.("creator", "capture-worklet-format", {
              contextFrames: blockFrames, inputFrames: data.blockFrames, sampleRate,
            });
            blockFrames = input.bounds.minimum = data.blockFrames;
            return;
          }
          if ("discontinuity" in data) {
            if (session === active) logDiagnostic?.("creator", "capture-worklet-gap", {
              ...data.discontinuity, sampleRate: audioContext.sampleRate,
              contextMs: audioContext.currentTime * 1000,
            });
            return;
          }
          if ("samples" in data) receivedPcm = true;
          const receivedAt = logDiagnostic ? view.performance.now() : undefined;
          const clock = captureClock();
          if (session !== active) return;
          if ("closed" in data) {
            const window = replayWindows.get(data.closed);
            replayWindows.delete(data.closed);
            if (window && window.uri !== deletedTrack?.uri) {
              writeReplay(window, true);
              reportPackets(window, true);
              if (window.paused) void flushReplay();
            }
            return;
          }
          const window = replayWindows.get(data.id);
          if (!window || window.uri === deletedTrack?.uri || (recordingTrack?.uri === window.uri && recordingTrack.complete)) return;
          const current = clock && window === replay;
          const previousEnd = window.receivedThrough ?? window.from;
          window.receivedThrough = data.firstFrame + data.samples.length / 2;
          const dropout = input.queue(window.pending, data, current ? inspectAudio : undefined);
          const pendingCount = window.pending.length;
          const zero = current && dropout ? window.pending.findLast(batch => batch.suspect) : undefined;
          if (dropout && window === replay && window.heard && !state.message) setMessage(state.retryMissing ? retryMessage : dropoutMessage);
          if (current && data.firstFrame > previousEnd) interrupted(previousEnd, data.firstFrame);
          if (window.resumed) {
            // Inspect even the final packet of a paused or rewound take.
            // Clear any pre-roll interruption before reporting new zeros.
            if (current && window.missed) retryMissed(window);
            checkResume(window, data, !!current, zero);
          }
          writeReplay(window);
          if (zero) interrupted(zero.firstFrame, zero.firstFrame + zero.samples.length / 2, true);
          if (current && window.missed) retryMissed(window);
          // Aggregate on the receiving thread. Never log individual render
          // blocks or send extra messages through the audio worklet.
          if (receivedAt !== undefined && logDiagnostic) {
            const stats = window.stats ??= { packets: 0, frames: 0, suspects: 0, peakPending: 0,
              peakLagMs: 0, peakHandlerMs: 0, discontinuities: 0, lastReport: receivedAt };
            if (stats.packets && data.firstFrame !== previousEnd) stats.discontinuities++;
            stats.packets++;
            stats.frames += data.samples.length / 2;
            if (dropout) stats.suspects++;
            stats.peakPending = Math.max(stats.peakPending, pendingCount);
            const receivedMs = clock?.audioMs ?? audioContext.currentTime * 1000;
            stats.peakLagMs = Math.max(stats.peakLagMs, receivedMs - window.receivedThrough * 1000 / sampleRate);
            stats.peakHandlerMs = Math.max(stats.peakHandlerMs, view.performance.now() - receivedAt);
            if (receivedAt - stats.lastReport >= 5000) {
              stats.lastReport = receivedAt;
              reportPackets(window, false);
            }
          }
        };
        node.onprocessorerror = () => {
          if (session !== active) return;
          void flushReceivedAudio?.(false);
          void flushReplay();
          stopWatching?.();
          stopWatching = undefined;
          syncProcessing = undefined;
          syncRecordingTrack();
          node.port.close();
          source.disconnect(node);
          node.disconnect();
          worklet = undefined;
          view.clearInterval(timer);
          setMessage("This client couldn't start audio recording. Live visualizer only.");
        };
        source.connect(node).connect(output).connect(audioContext.destination);
        const playbackMessage = () => recordingAllowed && !usingLocalAudio && host.paused() ? pausedMessage : "";
        const syncWorklet = (checkVolume = false) => {
          // The volume event can be missing even after a successful lock.
          if (checkVolume === true) updateCaptureVolume(host.volume());
          if (!state.message || state.message === pausedMessage) setMessage(playbackMessage());
          syncRecordingTrack();
          return captureClock();
        };
        syncProcessing = syncWorklet;
        const stopControls = host.watchControls(syncWorklet);
        const stopInput = input.watch();
        stopWatching = () => { stopInput(); stopControls(); };
        syncWorklet(true);
        await restoreStartPlayback(true);
        if (session !== active) return;
        logDiagnostic?.("creator", "capture-armed", {
          positionMs: host.position(), playing: host.playing() && !host.paused(),
        });
        if (state.message === preparingMessage) setMessage(playbackMessage());
        timer = view.setInterval(() => {
          const clock = syncWorklet(true);
          if (!diagnosticLoggingEnabled() || queuedAudio || reportedStall) return;
          if (!recordingAllowed || usingLocalAudio || recordingTrack?.complete || !host.playing() || host.djNarrating()) {
            waitingSince = undefined;
            return;
          }
          const now = view.performance.now();
          waitingSince ??= now;
          if (now - waitingSince >= 4000) {
            reportedStall = true;
            logDiagnostic?.("creator", "capture-waiting-for-audio", {
              volume, receivedPcm, streamMuted: audio.muted, context: audioContext.state,
              hasPlaybackClock: !!clock, volumeLocked: !!state.volumeLocked,
            });
          }
        }, 250);
      } catch {
        if (session === active) {
          void restoreStartPlayback(true);
          stopWatching?.();
          stopWatching = undefined;
          syncProcessing = undefined;
          syncRecordingTrack();
          worklet?.port.close();
          worklet?.disconnect();
          worklet = undefined;
          setMessage("This client couldn't start audio recording. Live visualizer only.");
        }
      }
    } catch (error) {
      stop(captureError(error));
    }
  }


  return {
    disposeOutputGuard: () => outputGuard?.dispose(),
    start(scope: string) {
      if (!session && !stoppingSession) confirmVolumeChanges(output => void start(scope, output));
    },
    async skipToMissing(uri: string) {
      const currentUri = host.trackUri();
      const duration = host.duration();
      const revision = transportRevision;
      const source = session;
      const canSeek = () => duration > 0 && !usingLocalAudio && !host.djNarrating() && !!currentUri &&
        currentUri === uri && host.trackUri() === currentUri && host.duration() === duration &&
        transportRevision === revision && session === source;
      if (!canSeek()) throw new Error("Open this track in Spotify playback to skip to missing audio.");
      recovery.cancel();
      manualSeek?.abort();
      const controller = new AbortController();
      manualSeek = controller;
      let phase: "lookup" | "seek" = "lookup";
      let timer = 0;
      const deadline = new Promise<never>((_, reject) => {
        timer = view.setTimeout(() => {
          const error = new Error(phase === "lookup" ? "Finding missing audio timed out. Try again." : "Spotify didn't finish seeking. Try again.");
          controller.abort(error);
          reject(error);
        }, 8000);
      });
      const changed = () => new Error("Playback changed while looking for missing audio.");
      const skip = async () => {
        if (!await checkLocalPlayback()) throw new Error(localPlaybackMessage);
        await flushReplay();
        controller.signal.throwIfAborted();
        if (!canSeek()) throw changed();
        const gaps = await recordings.missing(uri, duration, controller.signal);
        controller.signal.throwIfAborted();
        if (!canSeek()) throw changed();
        const current = host.position();
        const gap = gaps.find(item => item.end > current) ?? gaps[0];
        if (!gap) return false;
        const previous = manualGap?.uri === uri && manualGap.start === gap.start && manualGap.end === gap.end
          ? manualGap : undefined;
        const attempt = previous ? previous.attempt + 1 : 0;
        const avoidZero = !!(previous?.avoidZero || previous?.survey?.target?.checked?.openingMute);
        const gapMode = gapRecovery(attempt, gap, duration, gaps, previous?.survey);
        const position = gapSeek(gap, duration, attempt, gap.seek, gapMode, avoidZero, previous?.survey);
        if (gapMode) gapMode.target = { startMs: gap.start, endMs: gap.end, seekMs: position };
        phase = "seek";
        let sent = false;
        await host.seek(position, () => {
          if (controller.signal.aborted || !canSeek()) return false;
          sent = true;
          transportRevision++;
          manualGap = { uri, start: gap.start, end: gap.end, attempt, survey: gapMode, avoidZero };
          if ((position > 0 && position < songStartMs && current > gap.end) || gapMode?.reachMs)
            rewind = { ms: current, seek: position, revision: transportRevision, recovery: gapMode };
          recoveryApproach = { uri, target: position, tolerance: 1000, recovery: gapMode };
          logDiagnostic?.("creator", "recording-manual-seek", {
            startMs: gap.start, endMs: gap.end, seekMs: position, attempt: attempt + 1,
            strategy: gapMode?.reachMs ? "wide" : "ordinary", reachMs: gapMode?.reachMs,
          });
          return true;
        });
        if (!sent) throw changed();
        if (manualSeek === controller && !controller.signal.aborted && !state.retryMissing && shouldSkipComplete()) recovery.suppress();
        return true;
      };
      try { return await Promise.race([skip(), deadline]); }
      catch (error) {
        logDiagnostic?.("creator", "skip-missing-audio-failed", { phase, timedOut: controller.signal.aborted });
        throw error;
      } finally {
        view.clearTimeout(timer);
        if (manualSeek === controller) {
          manualSeek = undefined;
          recovery.defer();
        }
      }
    },
    stop() {
      cancelVolumeWarning?.();
      return session?.stop() ?? stoppingSession;
    },
    setSkipComplete(skipComplete: boolean) {
      if (state.status !== "live" || state.skipComplete === skipComplete) return;
      recovery.cancel();
      skippedRecordings.clear();
      publish({ ...state, skipComplete });
      if (shouldSkipComplete()) syncProcessing?.();
    },
    blockRetries(block: boolean) {
      retriesBlocked = block;
      if (block && state.retryMissing) recovery.suspend();
      else if (!block) recovery.resume();
    },
    deferRetries: recovery.defer,
    setRecordingMode(editorOpen: boolean, autoRecord: boolean, retryMissing = state.retryMissing) {
      if (retryMissing !== state.retryMissing) {
        recovery.cancel();
        if (recordingTrack) {
          recordingTrack.attempts = [];
          recordingTrack.unavailableCount = 0;
          recordingTrack.retryAt = undefined;
          recordingTrack.blockGaps = undefined;
          // Turning retries off must also stop a pending rewind when the
          // separate skip-complete control is still enabled.
          if (!retryMissing && shouldSkipComplete()) {
            recovery.suppress();
          }
        }
        publish({ ...state, retryMissing, message: gapNotice() ? (retryMissing ? retryMessage : dropoutMessage) : state.message });
      }
      const allowed = editorOpen || autoRecord;
      const wasSkipping = shouldSkipComplete();
      autoRecording = autoRecord && !editorOpen;
      const skip = shouldSkipComplete();
      const skipChanged = wasSkipping !== skip;
      if (skipChanged) {
        recovery.cancel();
        skippedRecordings.clear();
      }
      if (!autoRecording) playlist.stop();
      if (recordingAllowed === allowed) {
        if (skipChanged && skip) syncProcessing?.();
        return;
      }
      recordingAllowed = allowed;
      recordingRevision++;
      spectrumAt = 0;
      syncProcessing?.();
      if (!allowed) void flushReplay();
    },
    transportChanged(position?: number) {
      if (state.retryMissing) {
        recovery.cancel();
        recovery.defer();
      }
      recoveryApproach = undefined;
      transportRevision++;
      if (deletedTrack) {
        deletedTrack.restartRequestedUntil = position !== undefined && position >= 0 && position < songStartMs
          ? view.performance.now() + 1500 : undefined;
      }
    },
    setLocalAudio(active: boolean) {
      usingLocalAudio = active;
      recoveryApproach = undefined;
      spectrumAt = 0;
      transportRevision++;
      syncProcessing?.();
    },
    state: () => state,
    spectrum(trackId: string) {
      spectrumRequestedAt = view.performance.now();
      if (!spectrumAt || spectrumRequestedAt - spectrumAt >= 180) return;
      if (trackId !== requestedTrack) {
        requestedUri = spotifySongUri(trackId);
        requestedTrack = trackId;
      }
      if (spectrumTrack === requestedUri) return spectrum;
    },
    subscribe: listeners.subscribe,
    sharePrompt,
    recordings,
  };
}

export type SpotifyCapture = ReturnType<typeof createSpotifyCapture>;
export const recordedAudioSaved = "lyssna-lyrics:recorded-audio-saved";
