import type { Host } from "../host";
import { diagnosticLoggingEnabled, logDiagnostic } from "../diagnostics";
import { readSettings, saveSettings } from "../settings";
import { spotifySongUri } from "../spotify-song";
import { spectrumBars, VISUALISER_BARS } from "../lyssna/visualiser-frame";
import { createSpectrumAnalyser, spectrumLevel, SPECTRUM_WINDOW_SIZE } from "./spectrum-analysis.js";
import analyserSource from "./spectrum-analysis.js?raw";
import { spotifyWindowMarker } from "./spotify-window";
import { createCapturedReplay, isRecordingComplete, recordedCoverage, savedAudioCleared, type RecordingPass, type ReplayPacket } from "./captured-replay";
import { trackCapture } from "./capture-sessions";
import { confirmRecordingVolume, recordingVolume } from "./recording-volume";
import processorSource from "./live-spectrum-processor.js?raw";
import { LIVE_ROWS } from "./spectrum-storage";
import { spotifyRecordingGain, spotifyVolumeGain, usesMeasuredSpotifyVolume } from "./spotify-volume-curve";

type CaptureHandle = { handle: string; origin?: string };
type CaptureDevices = MediaDevices & {
  setCaptureHandleConfig?(config: { handle?: string; exposeOrigin?: boolean; permittedOrigins?: string[] }): void;
};
type CaptureVideo = MediaStreamTrack & { getCaptureHandle?(): CaptureHandle | null };
type DisplayOptions = DisplayMediaStreamOptions & {
  preferCurrentTab: boolean;
  systemAudio: "exclude";
  windowAudio: "window" | "exclude";
  selfBrowserSurface: "include" | "exclude";
  monitorTypeSurfaces: "exclude";
  surfaceSwitching: "exclude";
};
type CaptureStatus = "idle" | "selecting" | "live";
type VisualiserFrame = { sequence: number; amplitudes: Float32Array };
type ReplayBatch = { firstFrame: number; samples: Float32Array };
const signalFloor = 10 ** (-120 / 20);
const visualiserInterval = 20;
const pcm24Scale = 0x800000;
const minimumCaptureVolume = 0.01;
const limiterRange = 2;
const limiterKnee = 0.97;
const minimumVideo = { width: { max: 16 }, height: { max: 16 }, frameRate: { max: 1 } };

function encodeCapture(samples: Float32Array) {
  return Int32Array.from(samples, (sample) =>
    Math.max(-pcm24Scale, Math.min(pcm24Scale - 1, Math.round(sample * pcm24Scale))));
}

// The preceding gain node maps input ±2 onto this curve. Normal peaks retain
// their shape, and only samples near full scale enter the soft ceiling.
const captureLimiter = Float32Array.from({ length: 2049 }, (_, index) => {
  const sample = (index / 1024 - 1) * limiterRange;
  const over = Math.abs(sample) - limiterKnee;
  return over <= 0 ? sample : Math.sign(sample) * (limiterKnee + over / (1 + over / (1 - limiterKnee)));
});

function captureError(error: unknown) {
  if (!(error instanceof Error)) return "Spotify couldn’t start audio sharing.";
  if (error.name === "NotAllowedError") return "Sharing was cancelled or blocked by this Spotify client (NotAllowedError).";
  return error.message || error.name;
}

type CaptureState = { status: CaptureStatus; message: string; scope?: string; volumeLocked?: boolean };
type RecordingTrack = { uri: string; duration: number; complete?: boolean; completeOnArrival?: boolean };

export function createSpotifyCapture(host: Host, view: Window & typeof globalThis = window) {
  const desktop = view.location.hostname === "xpui.app.spotify.com";
  const sharePrompt = desktop ? "Choose the Spotify window and enable window audio." : "Choose this Spotify tab and enable tab audio.";
  const listeners = new Set<() => void>();
  let state: CaptureState = { status: "idle", message: "" };
  let session: { stop(message?: string): Promise<void> } | undefined;
  let stoppingSession: Promise<void> | undefined;
  let transportRevision = 0;
  let recordingAllowed = false;
  let skipCompleteRecordings = false;
  let skipContext: string | undefined;
  const skippedRecordings = new Set<string>();
  let recordingRevision = 0;
  let usingLocalAudio = false;
  let syncProcessing: (() => void) | undefined;
  let recordingTrack: RecordingTrack | undefined;
  let deletedTrack: string | undefined;
  let unlockVolume: (() => void) | undefined;
  let cancelVolumeWarning: (() => void) | undefined;
  let volumeWarningAccepted = false;
  let volumeWarningShown = false;
  const spectrum = new Uint8Array(VISUALISER_BARS);
  let spectrumTrack = "";
  let spectrumAt = 0;

  function publish(next: CaptureState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function setStatus(status: CaptureStatus) { publish({ ...state, status }); }
  function setMessage(message: string) { if (message !== state.message) publish({ ...state, message }); }

  function syncVolumeLock() {
    const shouldLock = recordingTrack?.complete === false;
    if (shouldLock === !!unlockVolume) return;
    unlockVolume?.();
    unlockVolume = shouldLock ? host.lockVolume(recordingVolume) : undefined;
    publish({ ...state, volumeLocked: !!unlockVolume });
  }

  function skipSavedTrack(track: RecordingTrack) {
    if (!skipCompleteRecordings || !track.completeOnArrival || !host.playing() ||
      host.djNarrating() || host.repeat() === "track") return;
    const context = host.playbackContextUri();
    if (context !== skipContext) {
      skipContext = context;
      skippedRecordings.clear();
    }
    // Let playback continue if shuffle or repeat returns to a song in the same run of saved tracks.
    if (skippedRecordings.has(track.uri)) return;
    skippedRecordings.add(track.uri);
    transportRevision++;
    void Promise.resolve().then(() => {
      if (skipCompleteRecordings && recordingTrack === track) return host.next();
    }).catch(() => logDiagnostic("creator", "skip-saved-track-failed"));
  }

  function syncRecordingTrack() {
    const canRecord = recordingAllowed && !usingLocalAudio;
    const track = syncProcessing && (canRecord || deletedTrack) ? host.track() : undefined;
    const uri = track && spotifySongUri(track.id);
    if (uri && uri !== deletedTrack) deletedTrack = undefined;
    const duration = canRecord && uri && uri !== deletedTrack ? host.duration() : 0;
    if (uri && duration > 0) {
      if (recordingTrack?.uri === uri && recordingTrack.duration === duration) {
        skipSavedTrack(recordingTrack);
        return;
      }
      const target: RecordingTrack = { uri, duration };
      recordingTrack = target;
      void isRecordingComplete(uri, duration).then((complete) => {
        if (recordingTrack !== target || target.complete) return;
        target.complete = complete;
        target.completeOnArrival = complete;
        if (!complete) skippedRecordings.clear();
        syncVolumeLock();
        if (complete && skipCompleteRecordings) syncRecordingTrack();
      }).catch(() => {});
    } else recordingTrack = undefined;
    syncVolumeLock();
  }

  function confirmVolumeChanges(accept: () => void, promptView: Window = view) {
    const settings = readSettings();
    if (volumeWarningAccepted || settings.show_recording_prompt === false) { accept(); return; }
    if (cancelVolumeWarning) return;
    const shownBefore = volumeWarningShown || settings.recording_prompt_seen === true;
    cancelVolumeWarning = confirmRecordingVolume(promptView, desktop, shownBefore, (confirmed, remember) => {
      cancelVolumeWarning = undefined;
      if (!confirmed) return;
      volumeWarningAccepted = true;
      if (remember) {
        try { saveSettings({ ...readSettings(), show_recording_prompt: false }); }
        catch { logDiagnostic("creator", "recording-prompt-preference-save-failed"); }
      }
      accept();
    });
    if (!shownBefore) {
      volumeWarningShown = true;
      try { saveSettings({ ...readSettings(), recording_prompt_seen: true }); }
      catch { logDiagnostic("creator", "recording-prompt-seen-save-failed"); }
    }
  }

  const recordings = createCapturedReplay(
    (summary) => {
      if (recordingTrack?.uri === summary.uri && (summary.sealed || recordingTrack.complete === undefined)) {
        recordingTrack.complete = !!summary.sealed;
        syncVolumeLock();
      }
      view.dispatchEvent(new CustomEvent(recordedAudioSaved, { detail: summary }));
    },
    () => {
      logDiagnostic("creator", "capture-write-failed");
      setMessage("Couldn’t save all recorded audio. Check Spotify’s local storage space.");
    },
    (match) => logDiagnostic("creator", "recording-overlap-aligned", match),
  );
  const { append: appendReplay, flush: flushReplay } = recordings;

  async function start(scope: string) {
    if (session || stoppingSession) return;
    const devices: CaptureDevices | undefined = view.navigator.mediaDevices;
    const origin = view.location.origin;
    if (!devices?.getDisplayMedia || (!desktop && (!devices.setCaptureHandleConfig || origin === "null"))) {
      publish({ status: "idle", scope, message: "This Spotify client can’t verify Spotify-only audio sharing." });
      return;
    }

    const verification = new AbortController();
    let marker: ReturnType<typeof spotifyWindowMarker> | undefined;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let timer = 0;
    let saveTimer = 0;
    let worklet: AudioWorkletNode | undefined;
    let stopWatching: (() => void) | undefined;
    let stopVolume: (() => void) | undefined;
    let configured = false;
    let stopping: Promise<void> | undefined;
    let untrack: (() => void) | undefined;
    const recordingCleared = (event: Event) => {
      const uri = (event as CustomEvent<string | undefined>).detail;
      const track = host.track();
      if (uri && track && spotifySongUri(track.id) === uri) {
        // Keep sharing without immediately recreating the recording for this playthrough.
        deletedTrack = uri;
        recordingRevision++;
        skippedRecordings.delete(uri);
      }
      if (uri && uri !== recordingTrack?.uri) return;
      recordingTrack = undefined;
      syncRecordingTrack();
    };
    const stop = (notice = "") => {
      if (stopping) return stopping;
      if (session !== active) return Promise.resolve();
      session = undefined;
      spectrumAt = 0;
      view.clearInterval(timer);
      view.clearInterval(saveTimer);
      view.removeEventListener(savedAudioCleared, recordingCleared);
      stopWatching?.();
      stopVolume?.();
      unlockVolume?.();
      unlockVolume = undefined;
      syncProcessing = undefined;
      recordingTrack = undefined;
      deletedTrack = undefined;
      skippedRecordings.clear();
      if (worklet) {
        worklet.port.close();
        worklet.disconnect();
      }
      verification.abort();
      marker?.remove();
      stream?.getTracks().forEach((track) => track.stop());
      if (configured) {
        try { devices.setCaptureHandleConfig?.({ permittedOrigins: [] }); }
        catch { /* The document may already be unloading. */ }
      }
      if (context) void context.close().catch(() => {});
      stopping = stoppingSession = flushReplay().finally(() => {
        untrack?.();
        stoppingSession = undefined;
      });
      publish({ status: "idle", message: notice, scope });
      return stopping;
    };
    const active = { stop };
    session = active;
    view.addEventListener(savedAudioCleared, recordingCleared);
    untrack = trackCapture(stop);
    publish({ status: "selecting", message: sharePrompt, scope });
    try {
      const handle = view.crypto.randomUUID();
      if (desktop) marker = spotifyWindowMarker(view);
      else {
        devices.setCaptureHandleConfig?.({ handle, exposeOrigin: true, permittedOrigins: [origin] });
        configured = true;
      }
      context = new view.AudioContext();
      void context.resume().catch(() => {});
      const options: DisplayOptions = {
        video: desktop
          ? { displaySurface: "window", width: { max: 960 }, height: { max: 720 }, frameRate: { max: 1 } }
          : { displaySurface: "browser", ...minimumVideo },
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
      if (session !== active) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const [video] = stream.getVideoTracks() as CaptureVideo[];
      const [audio] = stream.getAudioTracks();
      if (!audio || audio.readyState !== "live") {
        throw new Error(desktop ? "The picker didn’t supply window audio. Enable Share window audio if offered." :
          "Spotify didn’t share an audio track. Enable tab audio in the picker if offered.");
      }
      let windowVerified = false;
      if (desktop) {
        if (video?.getSettings().displaySurface !== "window" || audio.label !== "Application Audio") {
          throw new Error("Choose the Spotify window with application audio. This client may only offer tab or system audio.");
        }
        setMessage("Verifying the Spotify window…");
        windowVerified = await marker!.matches(video, verification.signal);
        marker?.remove();
        if (session !== active) return;
        if (!windowVerified) throw new Error("Couldn’t verify the Spotify window. Keep it visible and choose it in the picker.");
      }
      const isSpotify = () => {
        if (video?.readyState !== "live") return false;
        if (desktop) return windowVerified && video.getSettings().displaySurface === "window" && audio.label === "Application Audio";
        const source = video?.getCaptureHandle?.();
        return video.getSettings().displaySurface === "browser" &&
          source?.handle === handle && source.origin === origin;
      };
      if (!isSpotify()) throw new Error("Choose the current Spotify tab. Other tabs, windows and system audio are rejected.");
      if (audio.readyState !== "live") throw new Error("Spotify audio sharing ended before capture started.");
      // Keep the track for source and end checks, without consuming its images.
      video.enabled = false;
      if (desktop) void video.applyConstraints(minimumVideo).catch(() => {});

      // Keep a partial recording on one sample grid. New recordings prefer the shared stream's rate.
      await flushReplay();
      const prior = scope === "auto" ? undefined : await recordedCoverage(scope).catch(() => undefined);
      if (session !== active) return;
      const sampleRate = prior?.sampleRate ?? audio.getSettings().sampleRate;
      if (sampleRate && sampleRate !== context.sampleRate) {
        const previous = context;
        try { context = new view.AudioContext({ sampleRate }); }
        catch (error) { if (prior) throw error; }
        if (context !== previous) {
          void previous.close().catch(() => {});
          void context.resume().catch(() => {});
        }
      }

      const stopped = () => stop("Spotify audio sharing ended.");
      video.addEventListener("ended", stopped, { once: true });
      audio.addEventListener("ended", stopped, { once: true });
      video.addEventListener("capturehandlechange", () => { if (!isSpotify()) stop("Spotify audio sharing ended when the source changed."); });
      // Only connect the verified audio track. Captured video is never stored.
      const source = context.createMediaStreamSource(new view.MediaStream([audio]));
      const audioContext = context;
      const gain = audioContext.createGain();
      const limiter = audioContext.createWaveShaper();
      limiter.curve = captureLimiter;
      source.connect(gain).connect(limiter);
      const measuredVolume = usesMeasuredSpotifyVolume(view);
      const captureLevel = (volume: number) => {
        if (volume === 0) return 0;
        const level = Math.max(minimumCaptureVolume, Math.min(1, volume));
        return measuredVolume
          ? spotifyRecordingGain / (limiterRange * spotifyVolumeGain(level))
          : 1 / (limiterRange * level);
      };
      const initialVolume = host.volume();
      let volume = Number.isFinite(initialVolume) ? initialVolume : 1;
      gain.gain.value = captureLevel(volume);
      const updateCaptureVolume = (next: number) => {
        if (next === volume || !Number.isFinite(next) || next < 0 || next > 1) return;
        if (!next || !volume) transportRevision++;
        volume = next;
        gain.gain.setTargetAtTime(captureLevel(volume), audioContext.currentTime, 0.008);
        syncProcessing?.();
      };
      stopVolume = host.watchVolume(updateCaptureVolume);
      let previousClock: { uri: string; ms: number; now: number; transportRevision: number } | undefined;
      let lastUri: string | undefined;
      let recordedRevision = recordingRevision;
      let recordingFrom = 0;
      let captureFrom = 0;
      let replayFrom = 0;
      let replayOrigin: number | undefined;
      let replayPass: RecordingPass = {};
      let lastOriginSample = -Infinity;
      const originSamples: number[] = [];
      const waitingReplay: ReplayBatch[] = [];
      const leadingAudio: ReplayPacket[] = [];
      let replayHeard = false;
      let receivedPcm = false;
      let queuedAudio = false;
      let reportedStall = false;
      let waitingSince: number | undefined;
      let suspendedSince = 0;
      let heard = false;
      const levels = new Uint16Array(LIVE_ROWS);
      setStatus("live");
      setMessage("");
      function musicTrack() {
        // The volume lock controls Spotify independently. Record at the
        // reported gain while the player acknowledges the volume change.
        if (!recordingAllowed || !volume || usingLocalAudio || !host.playing() || host.djNarrating()) return;
        const track = host.track();
        if (track) return spotifySongUri(track.id);
      }
      const captureClock = () => {
        if (session !== active) return;
        if (!isSpotify()) { stop("Spotify audio sharing ended when the source changed."); return; }
        const uri = musicTrack();
        if (!uri) {
          previousClock = undefined;
          suspendedSince = 0;
          return;
        }
        const now = view.performance.now();
        const audioMs = audioContext.currentTime * 1000;
        if (audioContext.state !== "running") {
          previousClock = undefined;
          if (!suspendedSince) {
            suspendedSince = now;
            void audioContext.resume().catch(() => {});
          }
          if (now - suspendedSince > 3000) stop("Spotify couldn’t start the audio analyser.");
          return;
        }
        suspendedSince = 0;
        const ms = host.position();
        const duration = host.duration();
        if (!Number.isFinite(ms) || duration <= 0) {
          previousClock = undefined;
          return;
        }
        const playback = { uri, ms, transportRevision };
        const switched = !!lastUri && lastUri !== uri;
        const recordingResumed = recordedRevision !== recordingRevision;
        lastUri = uri;
        recordedRevision = recordingRevision;
        const discontinuity = !previousClock || switched || recordingResumed || playback.transportRevision !== previousClock.transportRevision ||
          playback.ms < previousClock.ms - 40 || Math.abs(playback.ms - previousClock.ms - (now - previousClock.now)) > 100;
        if (discontinuity) {
          captureFrom = audioMs + 160;
          if (recordingResumed) recordingFrom = captureFrom;
          // Allow the first worklet batch at the beginning of a track. Other
          // discontinuities need time for the captured audio to catch up.
          const preroll = switched ? Math.max(0, Math.min(125, playback.ms - 25)) : 125;
          replayFrom = playback.ms < 200 ? Math.max(recordingFrom, audioMs - preroll) : captureFrom;
          replayOrigin = undefined;
          replayPass = {};
          lastOriginSample = -Infinity;
          originSamples.length = 0;
          waitingReplay.length = 0;
          leadingAudio.length = 0;
          replayHeard = false;
        }
        if (replayOrigin === undefined && originSamples.length < 5 && audioMs >= replayFrom && audioMs - lastOriginSample >= 15) {
          originSamples.push(ms - audioMs);
          lastOriginSample = audioMs;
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
      const sampleOnTimer = () => {
        setMessage("This client couldn't start audio recording. Live visualizer only.");
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = SPECTRUM_WINDOW_SIZE;
        limiter.connect(analyser);
        const samples = new Float32Array(SPECTRUM_WINDOW_SIZE);
        const amplitudes = new Float32Array(LIVE_ROWS);
        const analyse = createSpectrumAnalyser(audioContext.sampleRate, LIVE_ROWS);
        timer = view.setInterval(() => {
          const clock = captureClock();
          if (!clock || clock.audioMs < captureFrom || audio.muted) return;
          analyser.getFloatTimeDomainData(samples);
          analyse(samples, samples, samples.length / 2, amplitudes);
          if (encodeFrame(amplitudes)) updateVisualiser(clock.uri);
        }, visualiserInterval);
      };
      saveTimer = view.setInterval(recordings.flushLive, 1000);
      try {
        const url = view.URL.createObjectURL(new view.Blob([analyserSource, "\n", processorSource], { type: "text/javascript" }));
        try { await audioContext.audioWorklet.addModule(url); }
        finally { view.URL.revokeObjectURL(url); }
        if (session !== active) return;
        const node = new view.AudioWorkletNode(audioContext, "lyssna-live-spectrum", {
          processorOptions: { rows: LIVE_ROWS, interval: visualiserInterval },
          outputChannelCount: [1],
        });
        worklet = node;
        const output = audioContext.createGain();
        output.gain.value = 0;
        node.port.onmessage = ({ data }: MessageEvent<VisualiserFrame | ReplayBatch>) => {
          if ("samples" in data) receivedPcm = true;
          const clock = captureClock();
          if (!clock || audio.muted) return;
          if ("samples" in data) {
            if (clock.uri === deletedTrack || (recordingTrack?.uri === clock.uri && recordingTrack.complete)) return;
            const sampleRate = audioContext.sampleRate;
            const firstAllowed = Math.ceil(replayFrom * sampleRate / 1000);
            if (data.firstFrame + data.samples.length / 2 <= firstAllowed) return;
            if (replayOrigin === undefined) {
              waitingReplay.push(data);
              if (originSamples.length < 5 && waitingReplay.length < 3) return;
              // The median smooths clock jitter without changing the anchor halfway through a pass.
              originSamples.sort((a, b) => a - b);
              const origin = originSamples[Math.floor(originSamples.length / 2)] ?? clock.ms - clock.audioMs;
              replayOrigin = Math.round(origin * sampleRate / 1000);
            } else waitingReplay.push(data);
            for (const batch of waitingReplay) {
              const firstFrame = Math.max(batch.firstFrame, firstAllowed);
              const firstSample = (firstFrame - batch.firstFrame) * 2;
              const startFrame = firstFrame + replayOrigin;
              const remaining = Math.round(clock.duration * sampleRate / 1000) - startFrame;
              if (remaining <= 0 || firstSample >= batch.samples.length) continue;
              const samples = encodeCapture(batch.samples.subarray(firstSample, firstSample + remaining * 2));
              const packet = { uri: clock.uri, duration: clock.duration, startFrame, sampleRate, samples, pass: replayPass, bitrate: host.captureBitrate() };
              replayHeard ||= samples.some((sample) => Math.abs(sample) >= 512);
              if (!replayHeard) {
                leadingAudio.push(packet);
                if (leadingAudio.length > 50) leadingAudio.shift();
                continue;
              }
              if (leadingAudio.length) {
                leadingAudio.forEach(appendReplay);
                leadingAudio.length = 0;
              }
              if (!queuedAudio && diagnosticLoggingEnabled()) {
                logDiagnostic("creator", "capture-first-audio-queued", { volume, sampleRate });
              }
              queuedAudio = true;
              appendReplay(packet);
            }
            waitingReplay.length = 0;
            return;
          }
          if ((data.sequence + 0.5) * visualiserInterval >= captureFrom && encodeFrame(data.amplitudes)) {
            updateVisualiser(clock.uri);
          }
        };
        node.onprocessorerror = () => {
          if (session !== active) return;
          stopWatching?.();
          stopWatching = undefined;
          syncProcessing = undefined;
          syncRecordingTrack();
          node.port.close();
          limiter.disconnect(node);
          node.disconnect();
          worklet = undefined;
          view.clearInterval(timer);
          sampleOnTimer();
        };
        limiter.connect(node).connect(output).connect(audioContext.destination);
        let processing: boolean | undefined;
        const syncWorklet = () => {
          syncRecordingTrack();
          const next = !!musicTrack();
          if (next !== processing) node.port.postMessage(processing = next);
        };
        syncProcessing = syncWorklet;
        stopWatching = host.watchControls(syncWorklet);
        syncWorklet();
        timer = view.setInterval(() => {
          // Some clients miss the volume event after a programmatic change.
          updateCaptureVolume(host.volume());
          syncWorklet();
          const clock = captureClock();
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
              hasPlaybackClock: !!clock, volumeLocked: !!unlockVolume,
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
          sampleOnTimer();
        }
      }
    } catch (error) {
      stop(captureError(error));
    }
  }


  return {
    start(scope: string) {
      if (!session && !stoppingSession) confirmVolumeChanges(() => void start(scope));
    },
    confirmVolumeChanges,
    async skipToMissing(uri: string) {
      const track = host.track();
      const duration = host.duration();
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
        const position = await recordings.nextMissing(uri, duration, host.position(), controller.signal);
        controller.signal.throwIfAborted();
        if (!canSeek()) throw new Error("Playback changed while looking for missing audio.");
        if (position === undefined) return false;
        phase = "seek";
        transportRevision++;
        await host.seek(position);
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
    setRecordingMode(editorOpen: boolean, autoRecord: boolean, skipComplete: boolean) {
      const allowed = editorOpen || autoRecord;
      const skip = autoRecord && skipComplete && !editorOpen;
      const skipChanged = skipCompleteRecordings !== skip;
      if (skipChanged) {
        skipCompleteRecordings = skip;
        skippedRecordings.clear();
      }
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
    transportChanged: () => { transportRevision++; },
    setLocalAudio(active: boolean) {
      usingLocalAudio = active;
      spectrumAt = 0;
      transportRevision++;
      syncProcessing?.();
    },
    state: () => state,
    spectrum(trackId: string) {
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
