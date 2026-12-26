import { pcm24Scale } from "./pcm24";
import { checkLocalPlayback, localPlaybackMessage, playbackIsLocal, watchLocalPlayback } from "../spotify-connect";
import type { Host } from "../host";
import { diagnosticLoggingEnabled, logDiagnostic } from "../diagnostics";
import { readSettings, saveSettings } from "../settings";
import { spotifySongUri } from "../spotify-song";
import { spectrumBars, VISUALISER_BARS } from "../lyssna/visualiser-frame";
import { createSpectrumAnalyser, spectrumLevel, SPECTRUM_WINDOW_SIZE } from "./spectrum-analysis.js";
import { cacheRecordingCode, createCapturedReplay, dropoutLimits, listRecordedTracks, recordedCoverage, savedAudioCleared, type RecordingGap, type RecordingPass, type ReplayPacket } from "./captured-replay";
import { configureRecordingMatches, recordingAliases, recordingKey } from "./recording-identity";
import { openingConfirmationMs, recordingOrigin } from "./recording-origin";
import { autoRecordPlaylist } from "./auto-record-playlist";
import { creatorOwnsRepeat } from "./repeat";
import { waitForPlayer } from "../playback";
import { trackCapture } from "./capture-sessions";
import { recordingRoute, recoverRecordingOutput, watchOutputGuard } from "./recording-output";
import { confirmRecordingVolume, recordingVolume } from "./recording-volume";
import processorSource from "./live-spectrum-processor.js?inline-script";
import { LIVE_ROWS } from "./spectrum-storage";

type DisplayOptions = DisplayMediaStreamOptions & {
  preferCurrentTab: boolean;
  systemAudio: "exclude";
  windowAudio: "window" | "exclude";
  selfBrowserSurface: "include" | "exclude";
  monitorTypeSurfaces: "exclude";
  surfaceSwitching: "exclude";
};
type CaptureStatus = "idle" | "selecting" | "live";
type ReplayBatch = { suspect?: boolean; id: number; firstFrame: number; samples: Float32Array };
type ReplayWindow = {
  id: number; uri: string; duration: number; pass: RecordingPass;
  from: number; until?: number; paused?: boolean; resumeAt?: number; origin?: number; offsets: number[]; sampledAt: number;
  opening: boolean; latencyMs?: number;
  clockStart?: number; initialSpreadMs?: number; initialOriginFrame?: number;
  pending: ReplayBatch[]; leading: ReplayPacket[]; heard: boolean;
};
const signalFloor = 10 ** (-120 / 20);
const silentPlaybackLimitMs = 8000;
const retryMessage = "Checking missing audio. Playback may jump back to retry.";
const retryFailedMessage = "Some audio is still missing. Use Skip to missing to try again.";
const dropoutMessage = "Possible audio dropout. Use Skip to missing to record the gap again.";
const visualiserInterval = 20;
const seekSettlingMs = 160;
const maxLatencyMs = 125;
const songStartMs = 200;
// Spotify's confirmed pause position can trail its extrapolated clock.
const pauseBufferMs = 400;
const clockSamples = 9;
const stableSpreadMs = 8;
const clockTimeoutMs = 600;
const maxGapRetries = 3;
const maxTrackRetries = 12;
const retryCooldownMs = 5000;
const minimumVideo = { width: { max: 16 }, height: { max: 16 }, frameRate: { max: 1 } };

function encodeCapture(samples: Float32Array) {
  const pcm = new Int32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    pcm[i] = Math.max(-pcm24Scale, Math.min(pcm24Scale - 1, Math.round(samples[i] * pcm24Scale)));
  }
  return pcm;
}

// A shared stream can deliver exact stereo zeros without a timestamp gap.
// Ignore only abrupt, short dropouts. Keep fades, rests and the song edges.
// A stalled stream can span several 100 ms worklet batches.
function queueCaptureBatch(pending: ReplayBatch[], batch: ReplayBatch, sampleRate: number) {
  const { samples, firstFrame, id } = batch;
  const bounds = dropoutLimits(sampleRate);
  let previous = pending.at(-1);
  // Coalesce only trailing silent blocks, retaining the signal just before
  // the stall so the same boundary checks apply across worklet messages.
  while (previous && !previous.suspect && previous.samples.length <= bounds.limit * 2 &&
      previous.firstFrame + previous.samples.length / 2 === firstFrame &&
      previous.samples.every(value => value === 0)) {
    const before = pending.at(-2);
    if (!before || before.suspect || before.firstFrame + before.samples.length / 2 !== previous.firstFrame) break;
    const joined = new Float32Array(before.samples.length + previous.samples.length);
    joined.set(before.samples);
    before.samples = joined;
    pending.pop();
    previous = before;
  }
  const prior = previous && previous.firstFrame + previous.samples.length / 2 === firstFrame
    ? previous.samples : undefined;
  const limit = bounds.limit * 2;
  const minimum = bounds.minimum * 2;
  const edge = bounds.edge / pcm24Scale;
  const shoulder = bounds.shoulder * 2;
  function hasSignal(data: Float32Array, from: number, to: number) {
    for (let at = Math.max(0, from); at < Math.min(data.length, to); at++)
      if (Math.abs(data[at]) >= edge) return true;
    return false;
  }
  let keep = 0;
  let detected = false;
  let i = 0;
  if (prior) {
    while (i > -prior.length && i >= -limit &&
      prior[prior.length + i - 2] === 0 && prior[prior.length + i - 1] === 0) i -= 2;
  }
  while (i < samples.length) {
    if (i >= 0 && (samples[i] !== 0 || samples[i + 1] !== 0)) { i += 2; continue; }
    const start = i;
    i = Math.max(i, 0);
    while (i < samples.length && samples[i] === 0 && samples[i + 1] === 0) i += 2;
    if (i === samples.length || i - start < minimum || i - start > limit) continue;
    // Stream stalls can span partial render blocks after buffering or resampling.
    const frames = (i - start) / 2;
    const signalBefore = hasSignal(samples, start - shoulder, start) ||
      (prior && start < shoulder && hasSignal(prior, prior.length + start - shoulder, prior.length + start));
    if (!signalBefore || !hasSignal(samples, i, i + shoulder)) continue;

    // Split the batch without moving later samples. The hole remains eligible
    // for Skip to missing and prevents sealing the affected recording.
    if (start < 0 && previous) previous.samples = previous.samples.subarray(0, start);
    if (start > keep) pending.push({ id, firstFrame: firstFrame + keep / 2, samples: samples.subarray(keep, start) });
    // Keep the exact extent for a second, independently aligned pass.
    // A repeated musical rest can then be distinguished from another stall.
    pending.push({ id, firstFrame: firstFrame + start / 2, samples: new Float32Array(i - start), suspect: true });
    keep = i;
    detected = true;
    logDiagnostic("creator", "capture-zero-gap", {
      firstFrame: firstFrame + start / 2, frames, sampleRate,
    });
  }
  if (!keep) pending.push(batch);
  else pending.push({ id, firstFrame: firstFrame + keep / 2, samples: samples.subarray(keep) });
  return detected;
}

// Application sharing reports the input buffer. The worklet runs on the
// context render clock, which has its own processing buffer. Speaker latency
// is downstream of the loopback and is not added to the input estimate.
function captureDelayMs(context: AudioContext, reported: number | undefined, now: number) {
  const processing = Math.max(0, (context.baseLatency || 0) * 1000);
  if (reported && reported > 0 && reported * 1000 <= maxLatencyMs)
    return Math.min(maxLatencyMs, reported * 1000 + processing);
  const stamp = context.getOutputTimestamp?.();
  if (stamp?.performanceTime && stamp.contextTime && Math.abs(now - stamp.performanceTime) < 250) {
    const delay = (context.currentTime - stamp.contextTime) * 1000 - (now - stamp.performanceTime);
    if (delay > 0 && delay <= maxLatencyMs) return delay;
  }
  return Math.min(maxLatencyMs, processing);
}

function captureError(error: unknown) {
  if (!(error instanceof Error)) return "Spotify couldn’t start audio sharing.";
  if (error.name === "NotAllowedError") return "Sharing was cancelled or blocked by this Spotify client (NotAllowedError).";
  return error.message || error.name;
}

type CaptureState = { status: CaptureStatus; message: string; skipComplete: boolean; retryMissing: boolean; scope?: string; volumeLocked?: boolean };
type GapPlan = { controller: AbortController; gaps?: RecordingGap[]; index: number; seeking: boolean; recheckAt?: number };
type RecordingTrack = { uri: string; duration: number; complete?: boolean; hasAudio?: boolean; plan?: GapPlan; advancing?: boolean; attempts: RecordingGap[]; lookupFailures: number; missingFrames: number };
type DeletedTrack = { uri: string; position: number; paused: boolean; restartRequestedUntil?: number };

export function createSpotifyCapture(host: Host, view: Window & typeof globalThis = window) {
  configureRecordingMatches(host, listRecordedTracks, cacheRecordingCode);
  const desktop = view.location.hostname === "xpui.app.spotify.com";
  const sharePrompt = desktop ? "Choose the Spotify window and enable window audio." : "Choose this Spotify tab and enable tab audio.";
  const listeners = new Set<() => void>();
  let state: CaptureState = { status: "idle", message: "", skipComplete: false, retryMissing: readSettings().recording_retry_missing };
  let session: { stop(message?: string): Promise<void> } | undefined;
  let stoppingSession: Promise<void> | undefined;
  let transportRevision = 0;
  let recordingAllowed = false;
  let autoRecording = false;
  let retriesBlocked = false;
  let retryAfter = 0;
  let skipContext: string | undefined;
  const skippedRecordings = new Set<string>();
  let recordingRevision = 0;
  let usingLocalAudio = false;
  let syncProcessing: (() => void) | undefined;
  let resetTrackCapture: ((uri: string) => void) | undefined;
  let recordingTrack: RecordingTrack | undefined;
  let deletedTrack: DeletedTrack | undefined;
  let route: ReturnType<typeof recordingRoute> | undefined;
  let cancelVolumeWarning: (() => void) | undefined;
  let guideAccepted = false;
  let guideShown = false;
  const spectrum = new Uint8Array(VISUALISER_BARS);
  let spectrumTrack = "";
  let spectrumAt = 0;
  let spectrumRequestedAt = -Infinity;

  function publish(next: CaptureState) {
    state = next;
    listeners.forEach((listener) => listener());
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

  function cancelPlan() {
    if (!recordingTrack?.plan) return;
    recordingTrack.plan.controller.abort();
    recordingTrack.plan = undefined;
  }

  function liveTrack(track: RecordingTrack) {
    if (recordingTrack !== track || state.status !== "live" || !playbackIsLocal()) return false;
    const song = host.track();
    return recordingAllowed && !usingLocalAudio && !!song && spotifySongUri(song.id) === track.uri &&
      host.duration() === track.duration && host.playing() && !host.paused() && !host.djNarrating();
  }

  function canAdvance(track: RecordingTrack) {
    return shouldSkipComplete() && liveTrack(track) && host.repeat() !== "track";
  }

  function canFill(track: RecordingTrack) {
    if (track.complete !== false || !route?.locked()) return false;
    if (!state.retryMissing) return canAdvance(track);
    return !retriesBlocked && view.performance.now() >= retryAfter && liveTrack(track);
  }

  const gapNotice = () => [dropoutMessage, retryMessage, retryFailedMessage].includes(state.message);
  const attemptsFor = (track: RecordingTrack, gap: RecordingGap) =>
    track.attempts.filter(previous =>
      // A partial fill can shrink a hole. Nearby independent dropouts still
      // get their own attempts, even within the same capture batch.
      previous.start < gap.end && gap.start < previous.end &&
      (previous.end < track.duration || Math.abs(previous.start - gap.start) < 250)
    ).length;

  function skipRecordedAudio(track: RecordingTrack) {
    const position = host.position();
    if (!Number.isFinite(position) || track.plan?.seeking) return;
    if (track.plan?.recheckAt !== undefined) {
      if (position < track.plan.recheckAt) return;
      cancelPlan();
    }
    if (!track.plan) {
      const plan: GapPlan = { controller: new AbortController(), index: 0, seeking: false };
      track.plan = plan;
      if (!track.hasAudio) { plan.gaps = []; return; }
      const timer = view.setTimeout(() => plan.controller.abort(), 8000);
      // Let pending writes and overlap repairs finish before choosing a seek.
      void flushReplay().then(() => recordings.missing(track.uri, track.duration, plan.controller.signal)).then(gaps => {
        if (track.plan !== plan || track.complete) return;
        if (plan.controller.signal.aborted) throw new Error("Recording lookup timed out.");
        track.lookupFailures = 0;
        plan.gaps = state.retryMissing
          ? gaps.filter(gap => attemptsFor(track, gap) < maxGapRetries)
          : gaps;
        if (plan.gaps.length < gaps.length) {
          logDiagnostic("creator", "recording-retry-exhausted", {
            skipped: gaps.length - plan.gaps.length, remaining: plan.gaps.length, attempts: track.attempts.length,
          });
          if (!state.message || gapNotice()) setMessage(retryFailedMessage);
        } else if (state.message === retryMessage && gaps.every(gap => gap.end >= track.duration)) setMessage("");
        syncRecordingTrack();
      }).catch(() => {
        if (track.plan !== plan) return;
        if (state.retryMissing && (!state.message || gapNotice())) setMessage(retryFailedMessage);
        if (state.retryMissing && ++track.lookupFailures < maxGapRetries) {
          retryAfter = view.performance.now() + retryCooldownMs;
          cancelPlan();
        }
        logDiagnostic("creator", "auto-record-gap-lookup-failed");
      }).finally(() => view.clearTimeout(timer));
      return;
    }
    const plan = track.plan;
    const gaps = plan.gaps;
    if (!gaps || plan.index >= gaps.length) return;
    if (plan.index && position < gaps[plan.index - 1].end + 750) return;
    const gap = gaps[plan.index];
    const retry = state.retryMissing;
    const tail = gap.end >= track.duration;
    // Give Spotify longer to settle after a failed match. Preserve the
    // three-second ending lead-in and manual Skip to missing behavior.
    const attempt = retry ? attemptsFor(track, gap) : 0;
    const seek = Math.max(0, Math.min(gap.seek, gap.start - (attempt + 1) * 1000));
    const entered = () => {
      plan.index++;
      // Wait for the right side of the gap to reach storage. A failed
      // match may produce no save event, so also check on the player clock.
      if (retry && !tail) plan.recheckAt = gap.end + 1500;
    };
    // An open tail often just represents buffered audio still being written.
    const latestStart = retry ? gap.start + (tail ? 2000 : 0)
      : gap.ending ? gap.seek + 250 : gap.start + songStartMs;
    if (position >= seek - 250 && (position <= latestStart || plan.index > 0)) {
      entered();
      return;
    }
    if (retry && track.attempts.length >= maxTrackRetries) {
      plan.gaps = [];
      if (!state.message || gapNotice()) setMessage(retryFailedMessage);
      return;
    }
    const revision = transportRevision;
    const valid = () => track.plan === plan && canFill(track);
    plan.seeking = true;
    let dispatched = false;
    void host.seek(seek, () => {
      if (!valid() || transportRevision !== revision) return false;
      if (retry) {
        dispatched = true;
        track.attempts.push(gap);
        if (!state.message || gapNotice()) setMessage(retryMessage);
        logDiagnostic("creator", "recording-retry", {
          startMs: gap.start, endMs: gap.end, seekMs: seek, attempt: attempt + 1,
        });
      }
      entered();
      transportRevision++;
      return true;
    }).then(() => waitForPlayer(host, () => !valid() || Math.abs(host.position() - seek) < 1000, 2000))
      .then(arrived => { if (!arrived && valid()) throw new Error("Seek timed out."); })
      .catch(() => {
        if (track.plan !== plan) return;
        plan.gaps = [];
        plan.recheckAt = undefined;
        if (retry) {
          if (!dispatched) track.attempts.push(gap);
          retryAfter = view.performance.now() + retryCooldownMs;
          cancelPlan();
        }
        if (retry && (!state.message || gapNotice())) setMessage(retryFailedMessage);
        logDiagnostic("creator", "auto-record-seek-failed");
      })
      .finally(() => { plan.seeking = false; });
  }

  function syncVolumeLock() {
    const shouldLock = playbackIsLocal() && recordingTrack?.complete === false;
    // Keep the route stable across a track change while coverage is loading.
    if (!recordingTrack || recordingTrack.complete !== undefined) route?.setActive(shouldLock);
  }

  function syncAutoRecording(track: RecordingTrack) {
    // Reviewer and Creator own Repeat One. Allow gap repairs there, while canAdvance still blocks Next.
    if (autoRecording && !creatorOwnsRepeat(host) && playlist.hold(track.uri)) return;
    if (canFill(track)) return skipRecordedAudio(track);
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
    }).catch(() => logDiagnostic("creator", "skip-saved-track-failed"))
      .finally(() => { track.advancing = false; });
  }

  function syncRecordingTrack() {
    const canRecord = recordingAllowed && !usingLocalAudio;
    if (!syncProcessing || !canRecord || !autoRecording) playlist.stop();
    const track = syncProcessing && (canRecord || deletedTrack) ? host.track() : undefined;
    const uri = track && spotifySongUri(track.id);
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
      if (recordingTrack?.uri === uri && recordingTrack.duration === duration) {
        syncAutoRecording(recordingTrack);
        return;
      }
      cancelPlan();
      const target: RecordingTrack = { uri, duration, attempts: [], lookupFailures: 0, missingFrames: 0 };
      recordingTrack = target;
      void recordedCoverage(uri, true).then(saved => {
        if (recordingTrack !== target || target.complete) return;
        const complete = !!saved?.sealed;
        target.complete = complete;
        target.hasAudio = !!saved?.frames;
        logDiagnostic("creator", "capture-track-coverage", { complete, matchedByIsrc: recordingKey(uri) !== uri });
        if (complete) playlist.sealed(uri);
        else skippedRecordings.clear();
        syncVolumeLock();
        if (autoRecording || state.retryMissing) syncRecordingTrack();
      }).catch(() => {
        if (route && recordingTrack === target) void session?.stop("Couldn't check saved recording progress.");
      });
    } else {
      cancelPlan();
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
          catch { logDiagnostic("creator", "recording-prompt-preference-save-failed"); }
        }
        accept(output);
      });
    outputGuard?.schedule();
    if (showGuide && !shownBefore) {
      guideShown = true;
      try { saveSettings({ ...readSettings(), recording_prompt_seen: true }); }
      catch { logDiagnostic("creator", "recording-prompt-seen-save-failed"); }
    }
  }

  const recordings = createCapturedReplay(
    (summary) => {
      if (summary.edges) logDiagnostic("creator", "capture-v4-saved-edges", {
        ...summary.edges, frames: summary.frames, sampleRate: summary.sampleRate, durationMs: summary.duration,
      });
      if (summary.sealed) playlist.sealed(summary.uri);
      const track = recordingTrack;
      if (track?.uri === summary.uri) {
        track.hasAudio = true;
        if (summary.sealed) cancelPlan();
        else if (state.retryMissing && summary.missingFrames !== undefined) {
          const plan = track.plan;
          if (summary.missingFrames > track.missingFrames && plan && plan.recheckAt === undefined) {
            plan.recheckAt = 0;
          }
          track.missingFrames = summary.missingFrames;
        }
      }
      if (track?.uri === summary.uri && (summary.sealed || track.complete === undefined)) {
        track.complete = !!summary.sealed;
        if (summary.edges && track.attempts.length) logDiagnostic("creator", "recording-retry-complete", {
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
      logDiagnostic("creator", "capture-write-failed");
      setMessage("Couldn’t save all recorded audio. Check Spotify’s local storage space.");
    },
    (match) => logDiagnostic("creator", "recording-overlap-aligned", match),
  );
  const { append: appendReplay, flush: flushReplay } = recordings;

  async function start(scope: string, outputId?: string) {
    if (session || stoppingSession) return;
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
    let flushReceivedAudio: (() => void) | undefined;
    let stopping: Promise<void> | undefined;
    let untrack: (() => void) | undefined;
    const recordingCleared = (event: Event) => {
      playlist.stop();
      const uri = (event as CustomEvent<string | undefined>).detail;
      const track = host.track();
      if (uri && track && spotifySongUri(track.id) === uri) {
        // Keep sharing without immediately recreating the recording for this playthrough.
        deletedTrack = { uri, position: host.position(), paused: host.paused() };
        resetTrackCapture?.(uri);
        recordingRevision++;
        skippedRecordings.delete(uri);
      }
      if (uri && uri !== recordingTrack?.uri) return;
      cancelPlan();
      recordingTrack = undefined;
      syncRecordingTrack();
    };
    const leaving = () => { void stop(); };
    const stop = (notice = "") => {
      if (stopping) return stopping;
      if (session !== active) return Promise.resolve();
      session = undefined;
      spectrumAt = 0;
      view.clearInterval(timer);
      view.clearInterval(saveTimer);
      view.clearInterval(visualiserTimer);
      view.removeEventListener(savedAudioCleared, recordingCleared);
      view.removeEventListener("pagehide", leaving);
      const restoring = route?.stop();
      route = undefined;
      stopDeviceWatch();
      stopWatching?.();
      stopVolume?.();
      syncProcessing = undefined;
      resetTrackCapture = undefined;
      flushReceivedAudio?.();
      playlist.stop();
      cancelPlan();
      recordingTrack = undefined;
      deletedTrack = undefined;
      skippedRecordings.clear();
      if (worklet) {
        worklet.port.close();
        worklet.disconnect();
      }
      stream?.getTracks().forEach((track) => track.stop());
      if (context) void context.close().catch(() => {});
      stopping = stoppingSession = Promise.all([flushReplay(), restoring]).then(() => {}).finally(() => {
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
      // Capture Spotify's normal output before the share picker can change it.
      route = recordingRoute(host, outputId, message => {
        if (session === active) void stop(message);
        else if (!session) setMessage(message);
      }, () => {
        if (session === active) publish({ ...state, volumeLocked: route?.locked() });
      });
      context = new view.AudioContext();
      void context.resume().catch(() => {});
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
      const prior = scope === "auto" ? undefined : await recordedCoverage(scope, true).catch(() => undefined);
      if (session !== active) return;
      const streamSettings = audio.getSettings() as MediaTrackSettings & { latency?: number };
      const preferredRate = prior?.sampleRate ?? streamSettings.sampleRate;
      if (preferredRate && preferredRate !== context.sampleRate) {
        const previous = context;
        try { context = new view.AudioContext({ sampleRate: preferredRate }); }
        catch (error) { if (prior) throw error; }
        if (context !== previous) {
          void previous.close().catch(() => {});
          void context.resume().catch(() => {});
        }
      }

      const stopped = () => stop("Spotify audio sharing ended.");
      video.addEventListener("ended", stopped, { once: true });
      audio.addEventListener("ended", stopped, { once: true });
      // Only connect audio from the picker. No video frames are read or stored.
      const source = context.createMediaStreamSource(new view.MediaStream([audio]));
      const audioContext = context;
      // Spotify is already locked at full volume. Store the shared PCM at unity.
      logDiagnostic("creator", "capture-v4-format", {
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
        syncProcessing?.();
      };
      stopVolume = host.watchVolume(updateCaptureVolume);
      let previousClock: { uri: string; ms: number; now: number; transportRevision: number } | undefined;
      let lastUri: string | undefined;
      let recordedRevision = recordingRevision;
      let recordingFrom = 0;
      let captureFrom = 0;
      let replay: ReplayWindow | undefined;
      let nextReplayId = 0;
      let pause: { uri: string; ms: number; transportRevision: number } | undefined;
      const replayWindows = new Map<number, ReplayWindow>();
      let receivedPcm = false;
      let queuedAudio = false;
      let reportedStall = false;
      let waitingSince: number | undefined;
      let suspendedSince = 0;
      let heard = false;
      let silentFrom: number | undefined;
      const inspectAudio = (samples: Float32Array) => {
        if (samples.some(sample => Math.abs(sample) > signalFloor)) silentFrom = undefined;
      };
      const levels = new Uint16Array(LIVE_ROWS);
      setStatus("live");
      setMessage("");
      function musicTrack() {
        if (!recordingAllowed || !volume || usingLocalAudio || host.djNarrating()) return;
        if (syncProcessing && (!route?.locked() || volume < recordingVolume - 0.0001)) return;
        return host.track();
      }

      const sampleRate = audioContext.sampleRate;
      const toFrame = (ms: number) => Math.round(ms * sampleRate / 1000);
      function estimateOrigin(window: ReplayWindow) {
        const offsets = [...window.offsets].sort((a, b) => a - b);
        return offsets[Math.floor(offsets.length / 2)];
      }

      function endFrame(window: ReplayWindow, origin: number) {
        // An overlap match can move the current take earlier. Collect the
        // corresponding extra input frames before cutting off the fade.
        return toFrame(window.duration) - origin - toFrame(window.pass.placement?.offsetMs ?? 0);
      }

      function writeReplay(window: ReplayWindow, closing = false) {
        if (!window.pending.length) return;
        if (window.origin === undefined) {
          if (!closing && window.pending.length < 10) return;
          window.origin = estimateOrigin(window);
          if (window.origin === undefined) return;
        }
        if (window.opening) {
          const clockOrigin = window.origin;
          const lastBatch = window.pending.at(-1)!;
          // Keep the complete search interval together, including a quiet
          // pre-roll, until we can choose one origin for this entire pass.
          if (!closing && lastBatch.firstFrame + lastBatch.samples.length / 2 < -clockOrigin + toFrame(maxLatencyMs + openingConfirmationMs)) return;
          const opening = recordingOrigin(window.pending, window.from, clockOrigin, sampleRate, maxLatencyMs, window.latencyMs ?? 0);
          window.origin = opening.origin;
          window.opening = false;
          logDiagnostic("creator", "capture-v4-opening", {
            pass: window.id, reason: opening.reason, sampleRate, clockOrigin, originFrame: opening.origin,
            correctionMs: (opening.origin - clockOrigin) * 1000 / sampleRate,
            firstSignalMs: opening.firstSignal === undefined ? undefined : (opening.firstSignal + clockOrigin) * 1000 / sampleRate,
            quietFrames: opening.quietFrames, bufferedFromMs: (window.pending[0].firstFrame + clockOrigin) * 1000 / sampleRate,
          });
        }
        const first = Math.max(window.from, toFrame(window.resumeAt ?? 0) - window.origin);
        const end = Math.min(window.until ?? Infinity, endFrame(window, window.origin));
        // Keep the newest packets in memory until a late pause update can no
        // longer move their end back. Already saved audio is protected from overwrites.
        const readyThrough = closing || window.until !== undefined ? Infinity : toFrame(audioContext.currentTime * 1000 - pauseBufferMs);
        // Use the received frame clock as well as the render clock. Queued
        // messages may arrive late together after a main-thread stall.
        const newest = window.pending.at(-1)!;
        const safeThrough = newest.firstFrame + newest.samples.length / 2 - dropoutLimits(sampleRate).limit - 1;
        while (window.pending.length) {
          const batch = window.pending[0];
          const start = Math.max(batch.firstFrame, first);
          const last = Math.min(batch.firstFrame + batch.samples.length / 2, end);
          if (last > readyThrough || (!closing && batch.firstFrame + batch.samples.length / 2 > safeThrough)) break;
          window.pending.shift();
          if (last <= start) continue;
          const input = batch.samples.subarray((start - batch.firstFrame) * 2, (last - batch.firstFrame) * 2);
          if (!clippingReported && input.some(value => Math.abs(value) > 1)) {
            clippingReported = true;
            logDiagnostic("creator", "capture-v4-clipping", { sampleRate, positionMs: (start + window.origin) * 1000 / sampleRate });
          }
          const samples = encodeCapture(input);
          const packet: ReplayPacket = { uri: window.uri, duration: window.duration, startFrame: start + window.origin,
            sampleRate, samples, pass: window.pass,
            suspect: batch.suspect && start + window.origin > 0 && last < endFrame(window, window.origin) };
          if (!window.heard) {
            const audible = samples.findIndex((sample) => Math.abs(sample) >= 512);
            if (audible < 0) {
              window.leading.push(packet);
              if (window.leading.length > silentPlaybackLimitMs / 100) window.leading.shift();
              continue;
            }
            window.heard = true;
            const firstFrame = window.leading[0]?.startFrame ?? packet.startFrame;
            const audibleFrame = packet.startFrame + Math.floor(audible / 2);
            if (firstFrame <= 0 && audibleFrame >= 0) logDiagnostic("creator", "capture-v4-first-audio", {
              pass: window.id, firstCapturedMs: firstFrame * 1000 / sampleRate, audibleMs: audibleFrame * 1000 / sampleRate,
            });
            if (window.resumeAt !== undefined && diagnosticLoggingEnabled()) {
              logDiagnostic("creator", "capture-resume-first-audio", {
                pausedMs: window.resumeAt,
                firstCapturedMs: firstFrame * 1000 / sampleRate,
                firstAudibleMs: audibleFrame * 1000 / sampleRate,
                firstSavedMs: (window.leading[0]?.startFrame ?? packet.startFrame) * 1000 / sampleRate,
              });
            }
            window.leading.splice(0).forEach(appendReplay);
          }
          if (!queuedAudio) logDiagnostic("creator", "capture-first-audio-queued", { volume, sampleRate });
          queuedAudio = true;
          appendReplay(packet);
        }
      }
      flushReceivedAudio = () => {
        for (const window of replayWindows.values()) {
          if (window.uri !== deletedTrack?.uri && !(recordingTrack?.uri === window.uri && recordingTrack.complete)) writeReplay(window, true);
        }
      };

      function closeReplay(cutoff?: number) {
        if (!replay) return;
        replay.until = cutoff;
        worklet?.port.postMessage({ until: cutoff });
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
        const song = musicTrack();
        const uri = song && spotifySongUri(song.id);
        const now = view.performance.now();
        const audioMs = audioContext.currentTime * 1000;
        if (!uri || audio.muted) recordingFrom = audioMs;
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
            pause = { uri, ms, transportRevision };
            const origin = replay && (replay.origin ?? estimateOrigin(replay));
            const shift = toFrame(replay?.pass.placement?.offsetMs ?? 0);
            const cutoff = origin === undefined ? toFrame(audioMs) : Math.min(toFrame(audioMs + maxLatencyMs), toFrame(ms) - origin - shift);
            if (replay) {
              replay.paused = true;
              logDiagnostic("creator", "capture-paused", {
                positionMs: ms, previousMs: beforePause.ms, tailMs: (cutoff - toFrame(audioMs)) * 1000 / sampleRate,
              });
            }
            closeReplay(cutoff);
          } else if (!pause || pause.uri !== uri || playing || pause.transportRevision !== transportRevision || Math.abs(pause.ms - ms) > 65 ||
            recordedRevision !== recordingRevision) {
            if (paused && replay && diagnosticLoggingEnabled()) {
              logDiagnostic("creator", "capture-pause-buffer-skipped", {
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
            void audioContext.resume().catch(() => {});
          }
          if (now - suspendedSince > 3000) stop("Spotify couldn’t start the audio analyser.");
          return;
        }
        suspendedSince = 0;
        const playback = { uri, ms, transportRevision };
        const switched = !!lastUri && lastUri !== uri;
        // Let the worklet close the previous take before checking its ending
        // on Repeat One or a one-song playlist. Keep the track's retry count.
        if (previousClock?.uri === uri && previousClock.transportRevision === transportRevision &&
            previousClock.ms > duration - 2000 && ms < 1000 && previousClock.ms - ms > 1000) {
          cancelPlan();
          if (state.retryMissing) retryAfter = Math.max(retryAfter, view.performance.now() + pauseBufferMs);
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
          const resumeAt = !recordingResumed && pause?.uri === uri && pause.transportRevision === transportRevision &&
            ms >= pause.ms - 65 && ms <= pause.ms + pauseBufferMs ? pause.ms : undefined;
          if (pause && resumeAt === undefined && diagnosticLoggingEnabled()) {
            logDiagnostic("creator", "capture-resume-buffer-skipped", {
              pausedMs: pause.ms, positionMs: ms, sameTrack: pause.uri === uri,
              transportChanged: pause.transportRevision !== transportRevision, recordingModeChanged: recordingResumed,
            });
          }
          pause = undefined;
          const usePreroll = resumeAt !== undefined || ms < songStartMs;
          captureFrom = usePreroll ? audioMs : audioMs + seekSettlingMs;
          if (recordingResumed) recordingFrom = audioMs;
          if (worklet) {
            let finishAt: number | undefined;
            if (replay && previousClock && replay.origin !== undefined) {
              // A natural transition may arrive before the final audio block.
              const end = endFrame(replay, replay.origin);
              if (ms < songStartMs && previousClock.ms >= replay.duration - pauseBufferMs &&
                  end <= toFrame(audioMs + maxLatencyMs)) finishAt = end;
              replay.until = finishAt ?? toFrame(previousClock.ms) - replay.origin - toFrame(replay.pass.placement?.offsetMs ?? 0);
            }
            const from = usePreroll ? Math.max(recordingFrom, audioMs - pauseBufferMs) : captureFrom;
            // Never re-anchor a seek, a mid-song resume or a gapless
            // handoff to the preceding song's audio.
            const starting = !previousClock || (!switched && previousClock.ms < songStartMs && !replay?.heard &&
              previousClock.transportRevision === transportRevision);
            const opening = starting && ms < songStartMs && (resumeAt === undefined || resumeAt === 0) && !recordingTrack?.hasAudio;
            replay = { id: ++nextReplayId, uri, duration, from: toFrame(from), resumeAt, opening,
              pass: {
                report: (event, fields) => logDiagnostic("creator", event, fields),
                track: song?.title && song.artists ? {
                  uri, title: song.title, artists: song.artists, album: song.album, cover: song.cover, duration,
                } : undefined,
              }, offsets: [], sampledAt: -Infinity, pending: [], leading: [], heard: false };
            replayWindows.set(replay.id, replay);
            worklet.port.postMessage({ id: replay.id, resume: usePreroll, finishAt });
            if (resumeAt !== undefined) logDiagnostic("creator", "capture-resumed", { pausedMs: resumeAt, positionMs: ms });
          }
        }
        if (replay && replay.origin === undefined && toFrame(audioMs) >= replay.from && audioMs - replay.sampledAt >= 15) {
          // Spotify can hold its clock at startup and catch up in a jump.
          // Keep the PCM buffered and wait for a consistent run of offsets.
          const latencyMs = captureDelayMs(audioContext, streamSettings.latency, now);
          replay.latencyMs = latencyMs;
          replay.clockStart ??= audioMs;
          replay.sampledAt = audioMs;
          const offsets = replay.offsets;
          offsets.push(toFrame(ms - audioMs - latencyMs));
          if (offsets.length > clockSamples) offsets.shift();
          if (offsets.length === clockSamples) {
            const spreadMs = (Math.max(...offsets) - Math.min(...offsets)) * 1000 / sampleRate;
            replay.initialSpreadMs ??= spreadMs;
            replay.initialOriginFrame ??= estimateOrigin(replay);
            const elapsedMs = audioMs - replay.clockStart;
            if ((ms >= songStartMs && spreadMs <= stableSpreadMs) || elapsedMs >= clockTimeoutMs) {
              replay.origin = estimateOrigin(replay);
              logDiagnostic("creator", "capture-v4-clock", {
                pass: replay.id, opening: replay.opening, latencyMs, positionMs: ms, originFrame: replay.origin, sampleRate, spreadMs, elapsedMs,
                initialSpreadMs: replay.initialSpreadMs, initialOriginFrame: replay.initialOriginFrame,
              });
            }
          }
        }
        previousClock = { ...playback, now };
        return { uri, duration, ms, audioMs };
      };
      const encodeFrame = (amplitudes: Float32Array) => {
        if (!heard) {
          let peak = 0;
          for (let row = 0; row < LIVE_ROWS; row++) peak = Math.max(peak, amplitudes[row]);
          if (peak <= signalFloor) return false;
          heard = true;
        }
        for (let row = 0; row < LIVE_ROWS; row++) {
          levels[row] = spectrumLevel(amplitudes[row]);
        }
        return true;
      };
      const updateVisualiser = (uri: string) => {
        spectrumBars(spectrum, levels, 1, 0, true);
        spectrumTrack = uri;
        spectrumAt = view.performance.now();
      };
      // Keep FFTs off the real-time capture thread. A busy UI may skip a
      // visual frame without delaying the audio that goes to storage.
      const startVisualiser = () => {
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = SPECTRUM_WINDOW_SIZE;
        source.connect(analyser);
        const samples = new Float32Array(SPECTRUM_WINDOW_SIZE);
        const amplitudes = new Float32Array(LIVE_ROWS);
        const analyse = createSpectrumAnalyser(audioContext.sampleRate, LIVE_ROWS);
        visualiserTimer = view.setInterval(() => {
          const clock = captureClock();
          if (!clock || clock.audioMs < captureFrom || audio.muted) return;
          if (worklet && view.performance.now() - spectrumRequestedAt > 250) return;
          analyser.getFloatTimeDomainData(samples);
          inspectAudio(samples);
          analyse(samples, samples, samples.length / 2, amplitudes);
          if (encodeFrame(amplitudes)) updateVisualiser(clock.uri);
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
        node.port.onmessage = ({ data }: MessageEvent<ReplayBatch | { closed: number }>) => {
          if ("samples" in data) receivedPcm = true;
          const clock = captureClock();
          if (session !== active) return;
          if ("closed" in data) {
            const window = replayWindows.get(data.closed);
            replayWindows.delete(data.closed);
            if (window && window.uri !== deletedTrack?.uri) {
              writeReplay(window, true);
              if (window.paused) void flushReplay();
            }
            return;
          }
          if (audio.muted) return;
          if (clock && data.id === replay?.id) inspectAudio(data.samples);
          const window = replayWindows.get(data.id);
          if (!window || window.uri === deletedTrack?.uri || (recordingTrack?.uri === window.uri && recordingTrack.complete)) return;
          const dropout = queueCaptureBatch(window.pending, data, sampleRate);
          if (dropout && window === replay && window.heard && !state.message) setMessage(state.retryMissing ? retryMessage : dropoutMessage);
          writeReplay(window);
        };
        node.onprocessorerror = () => {
          if (session !== active) return;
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
        const syncWorklet = () => {
          syncRecordingTrack();
          return captureClock();
        };
        syncProcessing = syncWorklet;
        stopWatching = host.watchControls(syncWorklet);
        syncWorklet();
        timer = view.setInterval(() => {
          // Some clients miss the volume event after a programmatic change.
          updateCaptureVolume(host.volume());
          const clock = syncWorklet();
          if (!diagnosticLoggingEnabled() || queuedAudio || reportedStall) return;
          if (!recordingAllowed || usingLocalAudio || recordingTrack?.complete || !host.playing() || host.djNarrating()) {
            waitingSince = undefined;
            return;
          }
          const now = view.performance.now();
          waitingSince ??= now;
          if (now - waitingSince >= 4000) {
            reportedStall = true;
            logDiagnostic("creator", "capture-waiting-for-audio", {
              volume, receivedPcm, streamMuted: audio.muted, context: audioContext.state,
              hasPlaybackClock: !!clock, volumeLocked: !!state.volumeLocked,
            });
          }
        }, 250);
      } catch {
        if (session === active) {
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
      if (state.retryMissing) {
        cancelPlan();
        retryAfter = view.performance.now() + retryCooldownMs;
      }
      const track = host.track();
      const duration = host.duration();
      if (!await checkLocalPlayback()) throw new Error(localPlaybackMessage);
      const canSeek = () => duration > 0 && !usingLocalAudio && !host.djNarrating() && !!track &&
        spotifySongUri(track.id) === uri && host.track()?.id === track.id && host.duration() === duration;
      if (!canSeek()) throw new Error("Open this track in Spotify playback to skip to missing audio.");
      const controller = new AbortController();
      let phase: "lookup" | "seek" = "lookup";
      let timer = 0;
      const deadline = new Promise<never>((_, reject) => {
        timer = view.setTimeout(() => {
          const error = new Error(phase === "lookup" ? "Finding missing audio timed out. Try again." : "Spotify didn't finish seeking. Try again.");
          controller.abort(error);
          reject(error);
        }, 8000);
      });
      const skip = async () => {
        const gaps = await recordings.missing(uri, duration, controller.signal);
        const current = host.position();
        const position = (gaps.find(gap => gap.end > current) ?? gaps[0])?.seek;
        controller.signal.throwIfAborted();
        if (!canSeek()) throw new Error("Playback changed while looking for missing audio.");
        if (position === undefined) return false;
        phase = "seek";
        transportRevision++;
        await host.seek(position, () => !controller.signal.aborted && canSeek());
        return true;
      };
      try { return await Promise.race([skip(), deadline]); }
      catch (error) {
        logDiagnostic("creator", "skip-missing-audio-failed", { phase, timedOut: controller.signal.aborted });
        throw error;
      } finally { view.clearTimeout(timer); }
    },
    stop() {
      cancelVolumeWarning?.();
      return session?.stop() ?? stoppingSession;
    },
    setSkipComplete(skipComplete: boolean) {
      if (state.status !== "live" || state.skipComplete === skipComplete) return;
      cancelPlan();
      skippedRecordings.clear();
      publish({ ...state, skipComplete });
      if (shouldSkipComplete()) syncProcessing?.();
    },
    blockRetries(block: boolean) {
      retriesBlocked = block;
      if (block && state.retryMissing) cancelPlan();
    },
    deferRetries() {
      retryAfter = view.performance.now() + retryCooldownMs;
    },
    setRecordingMode(editorOpen: boolean, autoRecord: boolean, retryMissing = state.retryMissing) {
      if (retryMissing !== state.retryMissing) {
        cancelPlan();
        if (recordingTrack) {
          recordingTrack.attempts = [];
          recordingTrack.lookupFailures = 0;
          // Turning retries off must also stop a pending rewind when the
          // separate skip-complete control is still enabled.
          if (!retryMissing && shouldSkipComplete()) {
            recordingTrack.plan = { controller: new AbortController(), gaps: [], index: 0, seeking: false };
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
        cancelPlan();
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
        retryAfter = view.performance.now() + retryCooldownMs;
        cancelPlan();
      }
      transportRevision++;
      if (deletedTrack) {
        deletedTrack.restartRequestedUntil = position !== undefined && position >= 0 && position < songStartMs
          ? view.performance.now() + 1500 : undefined;
      }
    },
    setLocalAudio(active: boolean) {
      usingLocalAudio = active;
      spectrumAt = 0;
      transportRevision++;
      syncProcessing?.();
    },
    state: () => state,
    spectrum(trackId: string) {
      spectrumRequestedAt = view.performance.now();
      if (spectrumAt && spectrumTrack === spotifySongUri(trackId) && view.performance.now() - spectrumAt < 180) return spectrum;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    sharePrompt,
    recordings,
  };
}

export type SpotifyCapture = ReturnType<typeof createSpotifyCapture>;
export const recordedAudioSaved = "lyssna-lyrics:recorded-audio-saved";
